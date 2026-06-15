/**
 * 画布同步队列模块，负责 pending create/update/delete 队列、自动保存和同步重试。
 */
import { computed } from 'vue'
import {
  syncCanvasEdges,
  syncCanvasNodes,
} from '@/api/canvas'
import { SYNC_DEBOUNCE_MS, SYNC_RETRY_MS } from './constants'
import {
  mapEdgeCreate,
  mapEdgeUpdate,
  mapNodeCreate,
  mapNodePositionUpdate,
  mapNodeUpdate,
  syncEdgeSignature,
  syncNodeSignature,
} from './utils/sync'
import type {
  ApiEdgeSyncCreateItem,
  ApiEdgeSyncUpdateItem,
  ApiNodeSyncCreateItem,
  ApiNodeSyncUpdateItem,
} from '@/types/api'
import type {
  AiFlowNode,
  CanvasEdge,
} from '@/types/canvas'
import type { StoreValue } from './context'
import type {
  CanvasHistorySnapshot,
  SyncableEdge,
} from './types'

/**
 * 同步队列管理依赖的外部状态与核心回调。
 */
interface CanvasSyncQueueDeps {
  /** 当前项目 ID */
  projectId: StoreValue<string>
  /** 画布节点列表 */
  nodes: StoreValue<AiFlowNode[]>
  /** 画布连接线（边）列表 */
  edges: StoreValue<CanvasEdge[]>
  /** 全局“保存中”状态的布尔指针 */
  saving: StoreValue<boolean>
  /** 全局“同步错误”状态指针 */
  syncError: StoreValue<string | null>
  /** 同步修改的版本标志，用来更新 hasPendingSync 依赖 */
  syncRevision: StoreValue<number>
  /** 当前选中的节点 ID 集合 */
  selectedNodeIds: StoreValue<Set<string>>
  /** 获取最近一次保存至服务端的快照数据 */
  getPersistedSnapshot: () => CanvasHistorySnapshot | null
  /** 应用选中节点的回调 */
  applySelection: (ids: Iterable<string>, primaryId?: string | null) => void
  /** 节点从画布移除时的通知回调 */
  onNodeRemoved: (id: string) => void
  /** 标记当前状态已被同步并持久化成功的归档回调 */
  markCurrentSnapshotPersisted: () => void
}

/**
 * 创建画布云端自动保存与差异同步管理器。
 * 
 * @param deps 依赖的状态项
 */
export function createCanvasSyncQueue(deps: CanvasSyncQueueDeps) {
  // 待同步的节点队列
  const pendingNodeCreates = new Map<string, ApiNodeSyncCreateItem>()
  const pendingNodeUpdates = new Map<string, ApiNodeSyncUpdateItem>()
  const pendingNodeDeletes = new Set<string>()

  // 待同步的连接线（边）队列
  const pendingEdgeCreates = new Map<string, ApiEdgeSyncCreateItem>()
  const pendingEdgeUpdates = new Map<string, ApiEdgeSyncUpdateItem>()
  const pendingEdgeDeletes = new Set<string>()

  // 本地删除的节点 ID，用于过滤边队列中属于已删节点的悬空边
  const locallyRemovedNodeIds = new Set<string>()

  // 定时器引用
  let syncTimer: ReturnType<typeof setTimeout> | null = null
  let retryTimer: ReturnType<typeof setTimeout> | null = null

  // 状态锁
  let flushing = false
  let flushAgain = false

  /**
   * 计算属性：当前是否有挂起、待同步给服务器的数据。
   */
  const hasPendingSync = computed(() => {
    deps.syncRevision.value // 声明依赖
    return hasPendingSyncValue()
  })

  /**
   * 检查同步队列是否有待保存数据。
   */
  function hasPendingSyncValue() {
    return (
      pendingNodeCreates.size > 0 ||
      pendingNodeUpdates.size > 0 ||
      pendingNodeDeletes.size > 0 ||
      pendingEdgeCreates.size > 0 ||
      pendingEdgeUpdates.size > 0 ||
      pendingEdgeDeletes.size > 0
    )
  }

  /**
   * 触发同步修改的版本号增加，促使 Vue 重新计算 hasPendingSync。
   */
  function touchSyncState() {
    deps.syncRevision.value += 1
  }

  /**
   * 清空所有待同步的增删改队列与缓存。
   */
  function clearPendingSyncQueues() {
    pendingNodeCreates.clear()
    pendingNodeUpdates.clear()
    pendingNodeDeletes.clear()
    pendingEdgeCreates.clear()
    pendingEdgeUpdates.clear()
    pendingEdgeDeletes.clear()
    locallyRemovedNodeIds.clear()
    touchSyncState()
  }

  /**
   * 差异差分同步核心算法：
   * 将当前画布状态与最近一次持久化的快照（base）进行全量字段的 Signature 差异化比对，
   * 重新计算并装填同步队列（例如：Undo 回退某步骤时，将与云端不同的变化重新装入队列并延迟上报）。
   */
  function rebuildPendingSyncFromPersisted() {
    clearPendingSyncQueues()

    const base = deps.getPersistedSnapshot()
    const baseNodes = new Map((base?.nodes ?? []).map(node => [node.id, node]))
    const currentNodes = new Map(deps.nodes.value.map(node => [node.id, node]))

    // 1. 计算节点的新增与修改差异
    for (const node of deps.nodes.value) {
      const persisted = baseNodes.get(node.id)
      if (!persisted) {
        pendingNodeCreates.set(node.id, mapNodeCreate(node))
      } else if (syncNodeSignature(node) !== syncNodeSignature(persisted)) {
        pendingNodeUpdates.set(node.id, mapNodeUpdate(node))
      }
    }
    // 2. 计算节点的删除差异
    for (const node of base?.nodes ?? []) {
      if (!currentNodes.has(node.id)) {
        pendingNodeDeletes.add(node.id)
        locallyRemovedNodeIds.add(node.id)
      }
    }

    // 3. 计算边的新增与修改差异
    const baseEdges = new Map(((base?.edges ?? []) as unknown as SyncableEdge[]).map(edge => [edge.id, edge]))
    const currentEdges = new Map((deps.edges.value as unknown as SyncableEdge[]).map(edge => [edge.id, edge]))
    for (const edge of deps.edges.value as unknown as SyncableEdge[]) {
      const persisted = baseEdges.get(edge.id)
      if (!persisted) {
        pendingEdgeCreates.set(edge.id, mapEdgeCreate(edge))
      } else if (syncEdgeSignature(edge) !== syncEdgeSignature(persisted)) {
        pendingEdgeUpdates.set(edge.id, mapEdgeUpdate(edge))
      }
    }
    // 4. 计算边的删除差异
    for (const edge of (base?.edges ?? []) as unknown as SyncableEdge[]) {
      if (!currentEdges.has(edge.id)) {
        pendingEdgeDeletes.add(edge.id)
      }
    }

    if (hasPendingSyncValue()) scheduleSync()
    else touchSyncState()
  }

  /**
   * 调度一次自动保存数据同步（带防抖）。
   * 
   * @param delay 防抖等待时长（毫秒，默认 500ms）
   */
  function scheduleSync(delay = SYNC_DEBOUNCE_MS) {
    touchSyncState()
    if (syncTimer) clearTimeout(syncTimer)
    syncTimer = setTimeout(() => {
      syncTimer = null
      void flushSync()
    }, delay)
  }

  /**
   * 调度同步失败重试任务。
   */
  function scheduleRetry() {
    if (retryTimer) return
    retryTimer = setTimeout(() => {
      retryTimer = null
      void flushSync()
    }, SYNC_RETRY_MS)
  }

  /**
   * 追踪添加新节点的动作并装入同步队列，防抖提交。
   * 
   * @param node 新节点对象
   */
  function trackNodeCreate(node: AiFlowNode) {
    pendingNodeDeletes.delete(node.id)
    pendingNodeCreates.set(node.id, mapNodeCreate(node))
    pendingNodeUpdates.delete(node.id)
    scheduleSync()
  }

  /**
   * 追踪节点数据更新动作并装入同步队列，防抖提交。
   * 
   * @param node 节点对象
   * @param update 局部更新的内容补丁（默认更新节点的全量属性）
   */
  function trackNodeUpdate(node: AiFlowNode, update = mapNodeUpdate(node)) {
    if (pendingNodeDeletes.has(node.id)) return
    const created = pendingNodeCreates.get(node.id)
    if (created) {
      // 合并到新创建的队列缓存中，不用单独发 Update 请求
      pendingNodeCreates.set(node.id, {
        ...created,
        title: node.data.title,
        status: node.data.status ?? created.status,
        position: update.position ?? created.position,
        payload: update.payload ?? created.payload,
      })
    } else {
      pendingNodeUpdates.set(node.id, {
        ...pendingNodeUpdates.get(node.id),
        ...update,
        id: node.id,
      })
    }
    scheduleSync()
  }

  /**
   * 追踪添加连接线的动作并入队列。
   * 
   * @param edge 边对象
   */
  function trackEdgeCreate(edge: SyncableEdge) {
    pendingEdgeDeletes.delete(edge.id)
    pendingEdgeCreates.set(edge.id, mapEdgeCreate(edge))
    pendingEdgeUpdates.delete(edge.id)
    scheduleSync()
  }

  /**
   * 追踪边属性修改（如果有）并入队列。
   * 
   * @param edge 边对象
   */
  function trackEdgeUpdate(edge: SyncableEdge) {
    if (pendingEdgeDeletes.has(edge.id)) return
    const created = pendingEdgeCreates.get(edge.id)
    if (created) {
      pendingEdgeCreates.set(edge.id, mapEdgeCreate(edge))
    } else {
      pendingEdgeUpdates.set(edge.id, {
        ...pendingEdgeUpdates.get(edge.id),
        ...mapEdgeUpdate(edge),
      })
    }
    scheduleSync()
  }

  /**
   * 标记某些节点已被用户在画布删除，清理对应节点的同步请求并放入 pending 删除队列中。
   * 
   * @param ids 节点 ID 数组
   */
  function markNodesRemoved(ids: string[]) {
    if (ids.length === 0) return
    const removed = new Set(ids)

    for (const id of ids) {
      deps.onNodeRemoved(id)
      locallyRemovedNodeIds.add(id)
      const wasCreated = pendingNodeCreates.delete(id)
      pendingNodeUpdates.delete(id)
      // 若该节点原本就在服务器存在（不是刚在本地建还没发的），需追加到待删除队列
      if (!wasCreated) pendingNodeDeletes.add(id)
    }

    // 剔除包含已被删节点的边的同步动作
    for (const [edgeId, edge] of pendingEdgeCreates) {
      if (removed.has(edge.source_node) || removed.has(edge.target_node)) {
        pendingEdgeCreates.delete(edgeId)
      }
    }
    for (const [edgeId, edge] of pendingEdgeUpdates) {
      if (
        (edge.source_node && removed.has(edge.source_node)) ||
        (edge.target_node && removed.has(edge.target_node))
      ) {
        pendingEdgeUpdates.delete(edgeId)
      }
    }

    // 剔除已删除节点的选中态
    deps.applySelection([...deps.selectedNodeIds.value].filter(id => !removed.has(id)))

    scheduleSync()
  }

  /**
   * 标记连接线已被删除，清理它们的同步，并追加到待删队列。
   * 
   * @param edgesToRemove 连接线数组
   * @returns 真正需要在云端执行删除操作的边 ID 数组
   */
  function markEdgesRemoved(edgesToRemove: SyncableEdge[]) {
    const deletedIds: string[] = []

    for (const edge of edgesToRemove) {
      // 若是由于节点已被本地删掉了而伴随移除的悬空边，直接过滤即可，无需发删除请求
      if (locallyRemovedNodeIds.has(edge.source) || locallyRemovedNodeIds.has(edge.target)) {
        pendingEdgeCreates.delete(edge.id)
        pendingEdgeUpdates.delete(edge.id)
        continue
      }

      const wasCreated = pendingEdgeCreates.delete(edge.id)
      pendingEdgeUpdates.delete(edge.id)
      if (!wasCreated) {
        pendingEdgeDeletes.add(edge.id)
        deletedIds.push(edge.id)
      }
    }

    if (edgesToRemove.length > 0) scheduleSync()
    return deletedIds
  }

  /**
   * 在一次成功的网络同步后，比对清除节点待同步队列中的已同步部分。
   */
  function clearPendingNodesSnapshot(snapshot: {
    nodeCreated: ApiNodeSyncCreateItem[]
    nodeUpdated: ApiNodeSyncUpdateItem[]
    nodeDeletedIds: string[]
  }) {
    for (const item of snapshot.nodeCreated) {
      if (pendingNodeCreates.get(item.id) === item) pendingNodeCreates.delete(item.id)
    }
    for (const item of snapshot.nodeUpdated) {
      if (pendingNodeUpdates.get(item.id) === item) pendingNodeUpdates.delete(item.id)
    }
    for (const id of snapshot.nodeDeletedIds) {
      pendingNodeDeletes.delete(id)
      locallyRemovedNodeIds.delete(id)
    }
    touchSyncState()
  }

  /**
   * 在一次成功的网络同步后，比对清除边连接关系待同步队列中的已同步部分。
   */
  function clearPendingEdgesSnapshot(snapshot: {
    edgeCreated: ApiEdgeSyncCreateItem[]
    edgeUpdated: ApiEdgeSyncUpdateItem[]
    edgeDeletedIds: string[]
  }) {
    for (const item of snapshot.edgeCreated) {
      if (pendingEdgeCreates.get(item.id) === item) pendingEdgeCreates.delete(item.id)
    }
    for (const item of snapshot.edgeUpdated) {
      if (pendingEdgeUpdates.get(item.id) === item) pendingEdgeUpdates.delete(item.id)
    }
    for (const id of snapshot.edgeDeletedIds) pendingEdgeDeletes.delete(id)
    touchSyncState()
  }

  /**
   * 立即开始执行云端同步事务（将队列中的所有差异推送给服务器）。
   */
  async function flushSync() {
    if (flushing) {
      flushAgain = true // 标记在当前同步完后再次发起一次同步以处理积压的修改
      return
    }
    if (!hasPendingSyncValue()) return

    // 同步开启，取消防抖和重试的定时器
    if (syncTimer) {
      clearTimeout(syncTimer)
      syncTimer = null
    }
    if (retryTimer) {
      clearTimeout(retryTimer)
      retryTimer = null
    }

    flushing = true
    deps.saving.value = true
    deps.syncError.value = null

    // 1. 抓取此刻队列的局部镜像快照
    const nodeCreated = [...pendingNodeCreates.values()]
    const nodeUpdated = [...pendingNodeUpdates.values()]
    const nodeDeleted = [...pendingNodeDeletes]
    const edgeCreated = [...pendingEdgeCreates.values()]
    const edgeUpdated = [...pendingEdgeUpdates.values()]
    const edgeDeleted = [...pendingEdgeDeletes]

    const nodeSnapshot = {
      nodeCreated,
      nodeUpdated,
      nodeDeletedIds: nodeDeleted,
    }
    const edgeSnapshot = {
      edgeCreated,
      edgeUpdated,
      edgeDeletedIds: edgeDeleted,
    }

    let succeeded = false
    try {
      // 2. 发起节点云同步
      if (nodeCreated.length > 0 || nodeUpdated.length > 0 || nodeDeleted.length > 0) {
        await syncCanvasNodes(deps.projectId.value, {
          created: nodeCreated,
          updated: nodeUpdated,
          deleted: nodeDeleted,
        })
        clearPendingNodesSnapshot(nodeSnapshot)
      }
      // 3. 发起边关系云同步
      if (edgeCreated.length > 0 || edgeUpdated.length > 0 || edgeDeleted.length > 0) {
        await syncCanvasEdges(deps.projectId.value, {
          created: edgeCreated,
          updated: edgeUpdated,
          deleted: edgeDeleted,
        })
        clearPendingEdgesSnapshot(edgeSnapshot)
      }
      succeeded = true
      deps.markCurrentSnapshotPersisted() // 重新对当前状态归档为持久化基准快照
    } catch (err) {
      deps.syncError.value = err instanceof Error ? err.message : '画布同步失败'
      scheduleRetry() // 失败进入重试循环
    } finally {
      flushing = false
      deps.saving.value = false
      // 如果同步期间有积压数据，或是虽然同步成功但同步期间有新改动，则再次调度同步
      if (flushAgain || (succeeded && hasPendingSyncValue())) {
        flushAgain = false
        scheduleSync()
      }
    }
  }

  /**
   * 独立同步某个节点的画布位置（如拖拽节点结束时调用）。
   * 
   * @param id 节点 ID
   */
  function syncNodePosition(id: string) {
    const node = deps.nodes.value.find(n => n.id === id)
    if (!node) return
    trackNodeUpdate(node, mapNodePositionUpdate(node))
  }

  return {
    hasPendingSync,
    clearPendingSyncQueues,
    rebuildPendingSyncFromPersisted,
    touchSyncState,
    trackNodeCreate,
    trackNodeUpdate,
    trackEdgeCreate,
    trackEdgeUpdate,
    markNodesRemoved,
    markEdgesRemoved,
    flushSync,
    syncNodePosition,
  }
}
