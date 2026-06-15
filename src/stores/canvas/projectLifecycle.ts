/**
 * 画布项目生命周期模块，负责加载、应用、保存和重置当前画布项目。
 */
import { getCanvasDetail } from '@/api/canvas'
import { mapCanvasDetailToProject } from '@/utils/mapCanvasDetail'
import { normalizeNodeMediaData } from '@/utils/nodeMedia'
import type {
  AiFlowNode,
  CanvasEdge,
  CanvasProject,
} from '@/types/canvas'
import type { StoreValue } from './context'

/**
 * 项目生命周期管理依赖的内部状态以及清理函数。
 */
interface CanvasProjectLifecycleDeps {
  /** 画布项目 ID */
  projectId: StoreValue<string>
  /** 画布项目名称 */
  projectName: StoreValue<string>
  /** 画布节点列表 */
  nodes: StoreValue<AiFlowNode[]>
  /** 连接线（边）列表 */
  edges: StoreValue<CanvasEdge[]>
  /** 加载中状态布尔指针 */
  loading: StoreValue<boolean>
  /** 选中节点 ID 引用 */
  selectedNodeId: StoreValue<string | null>
  /** 已选中节点 ID 集合 */
  selectedNodeIds: StoreValue<Set<string>>
  /** 多选框选是否激活 */
  multiSelectionActive: StoreValue<boolean>
  /** 同步网络错误指针 */
  syncError: StoreValue<string | null>
  
  // 各子模块的清理运行时及刷新同步回调
  clearAllTaskPolling: () => void
  clearAllMediaRuntime: () => void
  clearPendingSyncQueues: () => void
  clearHistory: () => void
  markCurrentSnapshotPersisted: () => void
  touchSyncState: () => void
  flushSync: () => Promise<void>
}

/**
 * 创建画布项目生命周期（拉取数据应用、保存、重置画布）管理器。
 * 
 * @param deps 依赖项
 */
export function createCanvasProjectLifecycle(deps: CanvasProjectLifecycleDeps) {
  
  /**
   * 将解析出的完整项目数据（节点、连线等）加载并应用到画布的状态层上。
   * 同时会彻底清空并重置所有模块的内部运行时状态（历史记录、上传状态、待同步队列等）。
   * 
   * @param project 结构化的画布项目对象
   */
  function applyProject(project: CanvasProject) {
    // 1. 停掉上一个项目的轮询与剪辑异步任务
    deps.clearAllTaskPolling()
    deps.clearAllMediaRuntime()
    
    // 2. 装填基础属性与清空选中
    deps.projectId.value = project.id
    deps.projectName.value = project.name
    deps.selectedNodeId.value = null
    deps.selectedNodeIds.value = new Set()
    deps.multiSelectionActive.value = false
    
    // 3. 克隆填充新节点并规整其媒体状态结构
    deps.nodes.value = (JSON.parse(JSON.stringify(project.nodes)) as AiFlowNode[]).map(node => ({
      ...node,
      data: normalizeNodeMediaData(node.data),
    }))
    
    // 4. 装填边列表
    deps.edges.value = JSON.parse(JSON.stringify(project.edges)) as CanvasEdge[]
    
    // 5. 状态全归档并清空历史与同步队列
    deps.clearPendingSyncQueues()
    deps.syncError.value = null
    deps.clearHistory()
    deps.markCurrentSnapshotPersisted()
    deps.touchSyncState()
  }

  /**
   * 根据项目 ID 从服务器拉取详细的画布配置，并加载到画布中。
   * 
   * @param id 项目 ID
   */
  async function loadProject(id: string) {
    deps.loading.value = true
    try {
      const { data } = await getCanvasDetail(id)
      applyProject(mapCanvasDetailToProject(data))
    } finally {
      deps.loading.value = false
    }
  }

  /**
   * 手动强制触发一次同步，将本地队列中的变更立即保存上报到云端。
   */
  async function saveCurrentProject() {
    await deps.flushSync()
  }

  /**
   * 彻底清空画布状态，重置当前项目为空白看板。
   */
  function resetCanvas() {
    deps.clearAllTaskPolling()
    deps.clearAllMediaRuntime()
    deps.nodes.value = []
    deps.edges.value = []
    deps.selectedNodeId.value = null
    deps.selectedNodeIds.value = new Set()
    deps.multiSelectionActive.value = false
    deps.clearPendingSyncQueues()
    deps.syncError.value = null
    deps.clearHistory()
    deps.markCurrentSnapshotPersisted()
    deps.touchSyncState()
  }

  return {
    applyProject,
    loadProject,
    saveCurrentProject,
    resetCanvas,
  }
}
