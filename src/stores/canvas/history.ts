/**
 * 画布历史模块，负责撤销/反撤销快照栈、历史合并和快照恢复。
 */
import { computed, shallowRef, triggerRef, type ComputedRef } from 'vue'
import { HISTORY_LIMIT, HISTORY_MERGE_MS } from './constants'
import type {
  CanvasHistoryEntry,
  CanvasHistorySnapshot,
  HistoryOptions,
} from './types'
import type {
  AiFlowNode,
  CanvasEdge,
} from '@/types/canvas'

interface StoreValue<T> {
  value: T
}

/**
 * 历史控制模块依赖的上下文和回调。
 */
interface CanvasHistoryDeps {
  /** 节点列表 */
  nodes: StoreValue<AiFlowNode[]>
  /** 边连接关系列表 */
  edges: StoreValue<CanvasEdge[]>
  /** 当前聚焦节点 ID */
  selectedNodeId: StoreValue<string | null>
  /** 已选中节点 ID 集合 */
  selectedNodeIds: StoreValue<Set<string>>
  /** 多选模式是否激活 */
  multiSelectionActive: StoreValue<boolean>
  /** 对快照中节点的属性进行统一格式化清洗的回调 */
  normalizeSnapshotNodes: (nodes: AiFlowNode[]) => AiFlowNode[]
  /** 选中状态的应用函数 */
  applySelection: (ids: Iterable<string>, primaryId?: string | null) => void
  /** 重构待同步队列的函数（在撤销/重做后需要基于变更重构队列） */
  rebuildPendingSyncFromPersisted: () => void
}

/**
 * 历史记录 API 结构。
 */
export interface CanvasHistoryApi {
  /** 是否可以撤销 */
  canUndo: ComputedRef<boolean>
  /** 是否可以重做 */
  canRedo: ComputedRef<boolean>
  /** 清空历史记录 */
  clearHistory: () => void
  /** 记录当前状态，并返回一个提效提交函数，用于提交修改后的新状态 */
  recordHistory: (label: string, options?: HistoryOptions) => () => void
  /** 在历史事务上下文中执行一个同步闭包，并在完成后自动归档为一步历史 */
  withHistory: <T>(label: string, action: () => T, options?: HistoryOptions) => T
  /** 标记当前状态已持久化成功（用于云端差异对比） */
  markCurrentSnapshotPersisted: () => void
  /** 获取最近一次保存至服务端的完整快照数据 */
  getPersistedSnapshot: () => CanvasHistorySnapshot | null
  /** 撤销一步 */
  undo: () => void
  /** 重做一步 */
  redo: () => void
  /** 查询当前历史记录捕获是否被暂停 */
  isHistoryPaused: () => boolean
}

/**
 * 创建画布历史管理子模块。
 * 
 * @param deps 依赖项
 */
export function createCanvasHistory(deps: CanvasHistoryDeps): CanvasHistoryApi {
  /** 撤销栈 */
  const undoStack = shallowRef<CanvasHistoryEntry[]>([])
  /** 重做栈 */
  const redoStack = shallowRef<CanvasHistoryEntry[]>([])

  /** 暂停历史捕获的计数器深度（计数器 > 0 时不记录历史） */
  let historyPauseDepth = 0
  /** 当前是否处于撤销/重做状态恢复期间 */
  let restoringHistory = false
  /** 缓存在内存中、与远端数据库状态一致的最后一份历史快照 */
  let persistedSnapshot: CanvasHistorySnapshot | null = null

  /** 是否可撤销 */
  const canUndo = computed(() => undoStack.value.length > 0)
  /** 是否可重做 */
  const canRedo = computed(() => redoStack.value.length > 0)

  /**
   * 深度复制一份历史快照，防止对象引用导致快照被后期直接修改。
   * 
   * @param snapshot 待复制的快照
   */
  function cloneSnapshot(snapshot: CanvasHistorySnapshot): CanvasHistorySnapshot {
    return {
      nodes: JSON.parse(JSON.stringify(snapshot.nodes)) as AiFlowNode[],
      edges: JSON.parse(JSON.stringify(snapshot.edges)) as CanvasEdge[],
      selectedNodeId: snapshot.selectedNodeId,
      selectedNodeIds: [...snapshot.selectedNodeIds],
      multiSelectionActive: snapshot.multiSelectionActive,
    }
  }

  /**
   * 捕获画布当前即时状态并返回为一个不可变的快照。
   */
  function captureSnapshot(): CanvasHistorySnapshot {
    return {
      nodes: JSON.parse(JSON.stringify(deps.nodes.value)) as AiFlowNode[],
      edges: JSON.parse(JSON.stringify(deps.edges.value)) as CanvasEdge[],
      selectedNodeId: deps.selectedNodeId.value,
      selectedNodeIds: [...deps.selectedNodeIds.value],
      multiSelectionActive: deps.multiSelectionActive.value,
    }
  }

  /**
   * 比较两个快照是否内容完全一致（序列化比对）。
   */
  function snapshotsEqual(a: CanvasHistorySnapshot, b: CanvasHistorySnapshot) {
    return JSON.stringify(a) === JSON.stringify(b)
  }

  /**
   * 清空全部撤销和重做栈。
   */
  function clearHistory() {
    undoStack.value = []
    redoStack.value = []
  }

  /**
   * 向撤销历史栈中推入一条记录，支持时间窗口内的同名 key 合并。
   * 
   * @param label 操作描述
   * @param before 修改前的状态快照
   * @param after 修改后的状态快照
   * @param options 历史记录选项
   */
  function pushHistoryEntry(
    label: string,
    before: CanvasHistorySnapshot,
    after: CanvasHistorySnapshot,
    options: HistoryOptions = {},
  ) {
    if (restoringHistory || historyPauseDepth > 0 || snapshotsEqual(before, after)) return

    const now = Date.now()
    const mergeWindowMs = options.mergeWindowMs ?? HISTORY_MERGE_MS
    const previous = undoStack.value.at(-1)

    // 如果指定了 mergeKey，且两次操作间隔在限定毫秒内，则合并两次修改（例如打字输入的中间状态合并）
    if (
      options.mergeKey &&
      redoStack.value.length === 0 &&
      previous?.mergeKey === options.mergeKey &&
      now - previous.timestamp <= mergeWindowMs
    ) {
      previous.after = cloneSnapshot(after)
      previous.timestamp = now
      triggerRef(undoStack)
      redoStack.value = []
      return
    }

    // 正常推入一条新纪录
    undoStack.value.push({
      label,
      before: cloneSnapshot(before),
      after: cloneSnapshot(after),
      mergeKey: options.mergeKey,
      timestamp: now,
    })

    // 限制历史栈最大深度
    if (undoStack.value.length > HISTORY_LIMIT) {
      undoStack.value.splice(0, undoStack.value.length - HISTORY_LIMIT)
    }
    triggerRef(undoStack)
    redoStack.value = [] // 产生新操作后清空重做栈
  }

  /**
   * 声明式记录历史。
   * 在操作开始前调用，捕获 before 状态，并返回一个闭包函数，在操作完成后执行该闭包完成最终归档。
   * 
   * @param label 动作标签
   * @param options 选项
   * @returns 结束本次操作时调用的提交闭包
   */
  function recordHistory(label: string, options?: HistoryOptions) {
    const before = captureSnapshot()
    let committed = false
    return () => {
      if (committed) return
      committed = true
      pushHistoryEntry(label, before, captureSnapshot(), options)
    }
  }

  /**
   * 在捕获历史的上下文中执行一个同步操作函数。它会自动记录 execution 前后的状态并提交为一条历史。
   * 
   * @param label 动作标签
   * @param action 执行的业务逻辑闭包
   * @param options 选项
   * @returns action 的返回值
   */
  function withHistory<T>(label: string, action: () => T, options?: HistoryOptions): T {
    const before = captureSnapshot()
    historyPauseDepth += 1 // 执行期间暂时挂起默认的历史记录监听，避免嵌套操作导致混乱
    try {
      return action()
    } finally {
      historyPauseDepth -= 1
      pushHistoryEntry(label, before, captureSnapshot(), options)
    }
  }

  /**
   * 恢复指定快照的数据到画布响应式状态上。
   * 
   * @param snapshot 待恢复的快照数据
   */
  function restoreSnapshot(snapshot: CanvasHistorySnapshot) {
    const next = cloneSnapshot(snapshot)
    deps.nodes.value = deps.normalizeSnapshotNodes(next.nodes)
    deps.edges.value = next.edges
    deps.selectedNodeId.value = next.selectedNodeId
    deps.selectedNodeIds.value = new Set(next.selectedNodeIds)
    deps.multiSelectionActive.value = next.multiSelectionActive
    deps.applySelection(next.selectedNodeIds, next.selectedNodeId)
    deps.multiSelectionActive.value = next.multiSelectionActive
  }

  /**
   * 标记当前画布状态已成功持久化保存到服务器。
   */
  function markCurrentSnapshotPersisted() {
    persistedSnapshot = captureSnapshot()
  }

  /**
   * 获取最近一次成功保存的快照。
   */
  function getPersistedSnapshot() {
    return persistedSnapshot
  }

  /**
   * 撤销操作。从 undoStack 出栈，并将当前状态入 redoStack。
   */
  function undo() {
    const entry = undoStack.value.pop()
    if (!entry) return
    triggerRef(undoStack)

    restoringHistory = true
    try {
      restoreSnapshot(entry.before)
      redoStack.value.push(entry)
      triggerRef(redoStack)
      deps.rebuildPendingSyncFromPersisted() // 重新差分对待同步队列进行更新
    } finally {
      restoringHistory = false
    }
  }

  /**
   * 重做（取消撤销）操作。从 redoStack 出栈并入 undoStack。
   */
  function redo() {
    const entry = redoStack.value.pop()
    if (!entry) return
    triggerRef(redoStack)

    restoringHistory = true
    try {
      restoreSnapshot(entry.after)
      undoStack.value.push(entry)
      triggerRef(undoStack)
      deps.rebuildPendingSyncFromPersisted() // 重新差分对待同步队列进行更新
    } finally {
      restoringHistory = false
    }
  }

  return {
    canUndo,
    canRedo,
    clearHistory,
    recordHistory,
    withHistory,
    markCurrentSnapshotPersisted,
    getPersistedSnapshot,
    undo,
    redo,
    isHistoryPaused: () => historyPauseDepth > 0,
  }
}
