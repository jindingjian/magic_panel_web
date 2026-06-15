/**
 * Pinia 画布 store 入口，负责创建核心状态、组装功能模块并暴露对外 API。
 */
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { v4 as uuidv4 } from 'uuid'
import { normalizeNodeMediaData } from '@/utils/nodeMedia'
import { createCanvasHistory } from './history'
import { createCanvasSelection } from './selection'
import { createCanvasSyncQueue } from './syncQueue'
import { createCanvasDocument } from './document'
import { createCanvasTasks } from './tasks'
import { createCanvasMedia } from './media'
import { createCanvasProjectLifecycle } from './projectLifecycle'
import type {
  AiFlowNode,
  CanvasEdge,
} from '@/types/canvas'
import type { StoreValue } from './context'
import type { CanvasHistorySnapshot } from './types'

/**
 * 定义并导出画布 Pinia Store，封装了画布的底层核心状态以及所有的组合式子模块方法。
 */
export const useCanvasStore = defineStore('canvas', () => {
  // ==========================================
  // 1. 声明底层响应式状态 (Refs)
  // ==========================================

  /** 画布关联的项目 ID */
  const projectId = ref('default')
  /** 画布项目名称 */
  const projectName = ref('默认画布')
  /** 所有的节点列表数据 */
  const nodes = ref<AiFlowNode[]>([])
  /** 所有的连接线（边）列表数据 */
  const edges = ref<CanvasEdge[]>([])
  
  /** 画布项目首次加载状态 */
  const loading = ref(false)
  /** 是否正在执行自动保存同步 */
  const saving = ref(false)
  
  /** 最近一个正在生成 AI 任务的节点 ID */
  const generatingNodeId = ref<string | null>(null)
  /** 正在生成 AI 任务的节点 ID 集合 */
  const generatingNodeIds = ref<Set<string>>(new Set())
  
  /** 当前主聚焦的选中节点 ID */
  const selectedNodeId = ref<string | null>(null)
  /** 当前选中的所有节点 ID 集合 */
  const selectedNodeIds = ref<Set<string>>(new Set())
  /** 画布多选框选是否激活 */
  const multiSelectionActive = ref(false)
  
  /** 数据同步异常消息 */
  const syncError = ref<string | null>(null)
  /** 同步修改的版本控制号 */
  const syncRevision = ref(0)

  /** 维护节点删除事件的回调钩子映射，提供给任务和媒体模块进行内部状态自清理 */
  const nodeRemovedHandlers = new Set<(id: string) => void>()
  
  /** 延迟声明的历史持久化快照相关方法，用于在模块组装时解决交叉引用依赖 */
  let getPersistedSnapshot = (): CanvasHistorySnapshot | null => null
  let markCurrentSnapshotPersisted = () => {}

  /**
   * 生成 UUID 的通用方法。
   */
  function createUuid() {
    return uuidv4()
  }

  // ==========================================
  // 2. 组装功能子模块
  // ==========================================

  // (1) 节点选中管理子模块
  const selection = createCanvasSelection({
    nodes: nodes as StoreValue<AiFlowNode[]>,
    selectedNodeId: selectedNodeId as StoreValue<string | null>,
    selectedNodeIds: selectedNodeIds as StoreValue<Set<string>>,
    multiSelectionActive: multiSelectionActive as StoreValue<boolean>,
  })

  // (2) 服务端防抖差分同步子模块
  const syncQueue = createCanvasSyncQueue({
    projectId: projectId as StoreValue<string>,
    nodes: nodes as StoreValue<AiFlowNode[]>,
    edges: edges as StoreValue<CanvasEdge[]>,
    saving: saving as StoreValue<boolean>,
    syncError: syncError as StoreValue<string | null>,
    syncRevision: syncRevision as StoreValue<number>,
    selectedNodeIds: selectedNodeIds as StoreValue<Set<string>>,
    getPersistedSnapshot: () => getPersistedSnapshot(),
    applySelection: selection.applySelection,
    onNodeRemoved: id => {
      for (const handler of nodeRemovedHandlers) handler(id)
    },
    markCurrentSnapshotPersisted: () => markCurrentSnapshotPersisted(),
  })

  // (3) 画布操作历史记录（撤销/重做）子模块
  const canvasHistory = createCanvasHistory({
    nodes: nodes as StoreValue<AiFlowNode[]>,
    edges: edges as StoreValue<CanvasEdge[]>,
    selectedNodeId: selectedNodeId as StoreValue<string | null>,
    selectedNodeIds: selectedNodeIds as StoreValue<Set<string>>,
    multiSelectionActive: multiSelectionActive as StoreValue<boolean>,
    normalizeSnapshotNodes: snapshotNodes => snapshotNodes.map(node => ({
      ...node,
      data: normalizeNodeMediaData(node.data),
    })),
    applySelection: selection.applySelection,
    rebuildPendingSyncFromPersisted: syncQueue.rebuildPendingSyncFromPersisted,
  })
  // 绑定延迟声明的方法
  getPersistedSnapshot = canvasHistory.getPersistedSnapshot
  markCurrentSnapshotPersisted = canvasHistory.markCurrentSnapshotPersisted

  // (4) 文档图元编辑子模块
  const document = createCanvasDocument({
    nodes: nodes as StoreValue<AiFlowNode[]>,
    edges: edges as StoreValue<CanvasEdge[]>,
    selectedNodeId: selectedNodeId as StoreValue<string | null>,
    selectedNodeIds: selectedNodeIds as StoreValue<Set<string>>,
    activeNode: selection.activeNode as StoreValue<AiFlowNode | undefined>,
    history: canvasHistory,
    createUuid,
    applySelection: selection.applySelection,
    setMultiSelectionActive: selection.setMultiSelectionActive,
    selectNode: selection.selectNode,
    trackNodeCreate: syncQueue.trackNodeCreate,
    trackNodeUpdate: syncQueue.trackNodeUpdate,
    trackEdgeCreate: syncQueue.trackEdgeCreate,
    markNodesRemoved: syncQueue.markNodesRemoved,
    markEdgesRemoved: syncQueue.markEdgesRemoved,
  })

  // (5) AI 异步生成任务轮询管理子模块
  const tasks = createCanvasTasks({
    projectId: projectId as StoreValue<string>,
    nodes: nodes as StoreValue<AiFlowNode[]>,
    edges: edges as StoreValue<CanvasEdge[]>,
    activeNode: selection.activeNode as StoreValue<AiFlowNode | undefined>,
    generatingNodeId: generatingNodeId as StoreValue<string | null>,
    generatingNodeIds: generatingNodeIds as StoreValue<Set<string>>,
    patchNodeData: document.patchNodeData,
  })
  // 挂载节点删除时的任务自动清空钩子
  nodeRemovedHandlers.add(tasks.stopNodeTask)

  // (6) 多媒体处理子模块
  const media = createCanvasMedia({
    projectId: projectId as StoreValue<string>,
    nodes: nodes as StoreValue<AiFlowNode[]>,
    selectedNodeId: selectedNodeId as StoreValue<string | null>,
    selectedNodeIds: selectedNodeIds as StoreValue<Set<string>>,
    createUuid,
    trackNodeCreate: syncQueue.trackNodeCreate,
    applySelection: selection.applySelection,
    connect: document.connect,
    patchNodeData: document.patchNodeData,
    submitNodeById: tasks.submitNodeById,
  })
  // 挂载节点删除时的媒体运行时自动清空钩子
  nodeRemovedHandlers.add(media.clearNodeMediaRuntime)

  // (7) 项目生命周期子模块
  const projectLifecycle = createCanvasProjectLifecycle({
    projectId: projectId as StoreValue<string>,
    projectName: projectName as StoreValue<string>,
    nodes: nodes as StoreValue<AiFlowNode[]>,
    edges: edges as StoreValue<CanvasEdge[]>,
    loading: loading as StoreValue<boolean>,
    selectedNodeId: selectedNodeId as StoreValue<string | null>,
    selectedNodeIds: selectedNodeIds as StoreValue<Set<string>>,
    multiSelectionActive: multiSelectionActive as StoreValue<boolean>,
    syncError: syncError as StoreValue<string | null>,
    clearAllTaskPolling: tasks.clearAllTaskPolling,
    clearAllMediaRuntime: media.clearAllMediaRuntime,
    clearPendingSyncQueues: syncQueue.clearPendingSyncQueues,
    clearHistory: canvasHistory.clearHistory,
    markCurrentSnapshotPersisted: canvasHistory.markCurrentSnapshotPersisted,
    touchSyncState: syncQueue.touchSyncState,
    flushSync: syncQueue.flushSync,
  })

  // ==========================================
  // 3. 聚合并导出状态与方法
  // ==========================================
  return {
    // 状态 (Refs / Computed)
    projectId,
    projectName,
    nodes,
    edges,
    loading,
    saving,
    generatingNodeId,
    generatingNodeIds,
    selectedNodeId,
    selectedNodeIds,
    multiSelectionActive,
    hasMultiSelection: selection.hasMultiSelection,
    syncError,
    hasPendingSync: syncQueue.hasPendingSync,
    canUndo: canvasHistory.canUndo,
    canRedo: canvasHistory.canRedo,
    activeNode: selection.activeNode,
    panelConfig: selection.panelConfig,
    nodePresets: selection.nodePresets,
    
    // 文档与图元编辑方法
    addNode: document.addNode,
    addConnectedNode: document.addConnectedNode,
    addNodeConnectedAtPosition: document.addNodeConnectedAtPosition,
    addDefaultNode: document.addDefaultNode,
    connect: document.connect,
    deleteSelectedNodes: document.deleteSelectedNodes,
    copySelectedNodes: document.copySelectedNodes,
    pasteCopiedNodes: document.pasteCopiedNodes,
    removeUpstreamAttachment: document.removeUpstreamAttachment,
    isNodeConnected: document.isNodeConnected,
    patchNodeData: document.patchNodeData,
    updateNodeContent: document.updateNodeContent,
    updateActivePrompt: document.updateActivePrompt,
    updateActiveAspectRatio: document.updateActiveAspectRatio,
    
    // 媒体处理方法
    splitMediaNode: media.splitMediaNode,
    splitAndUploadMediaNodes: media.splitAndUploadMediaNodes,
    clipAndUploadVideoNode: media.clipAndUploadVideoNode,
    uploadNodeMedia: media.uploadNodeMedia,
    
    // 同步队列管理方法
    flushSync: syncQueue.flushSync,
    markNodesRemoved: syncQueue.markNodesRemoved,
    markEdgesRemoved: syncQueue.markEdgesRemoved,
    syncNodePosition: syncQueue.syncNodePosition,
    
    // 选择管理方法
    selectNode: selection.selectNode,
    toggleNodeSelection: selection.toggleNodeSelection,
    setPrimarySelectedNode: selection.setPrimarySelectedNode,
    setMultiSelectionActive: selection.setMultiSelectionActive,
    applyNodeSelectionChanges: selection.applyNodeSelectionChanges,
    clearSelection: selection.clearSelection,
    
    // AI 任务管理方法
    isNodeGenerating: tasks.isNodeGenerating,
    submitActiveNode: tasks.submitActiveNode,
    
    // 项目生命周期与载入重置方法
    loadProject: projectLifecycle.loadProject,
    saveCurrentProject: projectLifecycle.saveCurrentProject,
    resetCanvas: projectLifecycle.resetCanvas,
    
    // 历史栈手动控制方法
    recordHistory: canvasHistory.recordHistory,
    clearHistory: canvasHistory.clearHistory,
    undo: canvasHistory.undo,
    redo: canvasHistory.redo,
  }
})
