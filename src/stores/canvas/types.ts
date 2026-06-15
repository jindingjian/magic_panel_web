/**
 * 画布 store 内部共享类型，负责描述历史快照、同步边和选择变更等结构。
 */
import type {
  AiFlowNode,
  CanvasEdge,
} from '@/types/canvas'

/**
 * 待同步的边关系接口。
 */
export interface SyncableEdge {
  /** 边的唯一标识符 */
  id: string
  /** 起始（源）节点的 ID */
  source: string
  /** 目标节点的 ID */
  target: string
  /** 边的附加数据 */
  data?: unknown
}

/**
 * 节点选择状态补丁包接口。
 */
export interface NodeSelectionPatch {
  /** 节点的 ID */
  id: string
  /** 该节点的新选中状态 */
  selected: boolean
}

/**
 * 画布历史状态快照接口。
 * 保存某一个瞬间的完整画布状态，用于 Undo/Redo 恢复。
 */
export interface CanvasHistorySnapshot {
  /** 画布节点列表的深度复制副本 */
  nodes: AiFlowNode[]
  /** 画布连接线列表的深度复制副本 */
  edges: CanvasEdge[]
  /** 当前主焦点的节点 ID */
  selectedNodeId: string | null
  /** 当前选中的所有节点 ID 数组 */
  selectedNodeIds: string[]
  /** 多选模式是否处于激活状态 */
  multiSelectionActive: boolean
}

/**
 * 历史记录操作选项。
 */
export interface HistoryOptions {
  /** 用于标识是否需要合并的 Key（相同 Key 且在时间窗内会合并历史） */
  mergeKey?: string
  /** 合并历史的时间窗口长度（毫秒） */
  mergeWindowMs?: number
}

/**
 * 历史记录栈中的单条记录项结构。
 */
export interface CanvasHistoryEntry {
  /** 历史步骤的可读文本标签（如“添加节点”、“修改提示词”） */
  label: string
  /** 执行该步骤前的状态快照 */
  before: CanvasHistorySnapshot
  /** 执行该步骤后的状态快照 */
  after: CanvasHistorySnapshot
  /** 合并标识 Key */
  mergeKey?: string
  /** 记录创建时的时间戳（毫秒） */
  timestamp: number
}
