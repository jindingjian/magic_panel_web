/**
 * 画布节点选择模块，负责激活节点、多选状态和节点 selected 标记同步。
 */
import { computed } from 'vue'
import { NODE_PRESETS, PANEL_CONFIG } from '@/constants/nodePresets'
import type {
  AiFlowNode,
  NodeKind,
} from '@/types/canvas'
import type { StoreValue } from './context'
import type { NodeSelectionPatch } from './types'

/**
 * 节点选择管理依赖的底层状态。
 */
interface CanvasSelectionDeps {
  /** 节点列表引用 */
  nodes: StoreValue<AiFlowNode[]>
  /** 当前主选中节点的 ID */
  selectedNodeId: StoreValue<string | null>
  /** 当前选中的所有节点 ID 集合 */
  selectedNodeIds: StoreValue<Set<string>>
  /** 多选框选是否处于激活状态 */
  multiSelectionActive: StoreValue<boolean>
}

/**
 * 创建画布选择管理子模块。
 * 
 * @param deps 依赖的底层状态
 */
export function createCanvasSelection(deps: CanvasSelectionDeps) {
  /**
   * 当前激活（作为焦点）的节点。
   * 优先返回 `selectedNodeId` 所指定的节点，其次返回选中的最后一个节点，最后返回节点列表中被标为 selected 的节点。
   */
  const activeNode = computed((): AiFlowNode | undefined => {
    if (deps.selectedNodeId.value) {
      const node = deps.nodes.value.find(n => n.id === deps.selectedNodeId.value)
      if (node) return node
    }
    const selectedIds = [...deps.selectedNodeIds.value]
    for (let index = selectedIds.length - 1; index >= 0; index -= 1) {
      const node = deps.nodes.value.find(n => n.id === selectedIds[index])
      if (node) return node
    }
    return deps.nodes.value.find(n => n.selected)
  })

  /**
   * 根据当前激活节点的类型，获取对应的属性面板控制配置。
   */
  const panelConfig = computed(() => {
    const kind: NodeKind = activeNode.value?.data?.kind ?? 'text'
    return PANEL_CONFIG[kind] ?? PANEL_CONFIG.text
  })

  /**
   * 节点创建预设配置。
   */
  const nodePresets = computed(() => NODE_PRESETS)

  /**
   * 计算属性：当前是否处于多选状态（选中节点数 > 1 或多选模式被激活）。
   */
  const hasMultiSelection = computed(
    () => deps.multiSelectionActive.value || deps.selectedNodeIds.value.size > 1,
  )

  /**
   * 应用新的节点选择集合，并更新节点对象上的 selected 标志属性。
   * 
   * @param ids 需要被选中的节点 ID 迭代器
   * @param primaryId 推荐的当前主选中节点 ID
   */
  function applySelection(ids: Iterable<string>, primaryId?: string | null) {
    const existingIds = new Set(deps.nodes.value.map(node => node.id))
    const validIds = [...new Set(ids)].filter(id => existingIds.has(id))
    const nextSelectedIds = new Set(validIds)

    deps.selectedNodeIds.value = nextSelectedIds

    // 计算主选中节点 ID (selectedNodeId)
    let nextPrimaryId: string | null
    if (primaryId && nextSelectedIds.has(primaryId)) {
      nextPrimaryId = primaryId
    } else if (deps.selectedNodeId.value && nextSelectedIds.has(deps.selectedNodeId.value)) {
      nextPrimaryId = deps.selectedNodeId.value
    } else {
      nextPrimaryId = validIds.at(-1) ?? null
    }
    deps.selectedNodeId.value = nextPrimaryId

    // 将属性变化应用到画布节点上，以便 Vue-Flow 渲染选中高亮
    deps.nodes.value.forEach(node => {
      node.selected = nextSelectedIds.has(node.id)
    })
  }

  /**
   * 批量应用节点选中状态的 Patch 补丁变更。
   * 
   * @param changes 包含节点 ID 和选中状态的补丁数组
   */
  function applyNodeSelectionChanges(changes: NodeSelectionPatch[]) {
    if (changes.length === 0) return

    const nextSelectedIds = new Set(deps.selectedNodeIds.value)
    let primaryId: string | null = null

    for (const change of changes) {
      if (change.selected) {
        nextSelectedIds.add(change.id)
        primaryId = change.id
      } else {
        nextSelectedIds.delete(change.id)
      }
    }

    applySelection(nextSelectedIds, primaryId)
  }

  /**
   * 显式开启或关闭多选操作状态。
   * 
   * @param active 是否开启
   */
  function setMultiSelectionActive(active: boolean) {
    deps.multiSelectionActive.value = active
  }

  /**
   * 切换单个节点的选中状态。
   * 
   * @param id 节点 ID
   */
  function toggleNodeSelection(id: string) {
    const nextSelectedIds = new Set(deps.selectedNodeIds.value)
    let primaryId: string | null = null

    if (nextSelectedIds.has(id)) {
      nextSelectedIds.delete(id)
    } else {
      nextSelectedIds.add(id)
      primaryId = id
    }

    applySelection(nextSelectedIds, primaryId)
  }

  /**
   * 将指定节点设置为主聚焦节点。
   * 
   * @param id 节点 ID
   */
  function setPrimarySelectedNode(id: string) {
    if (!deps.selectedNodeIds.value.has(id)) return
    deps.selectedNodeId.value = id
  }

  /**
   * 单选某一节点（清空当前其他所有选中，仅选中该节点，并将其作为主聚焦节点）。
   * 
   * @param id 节点 ID
   */
  function selectNode(id: string) {
    setMultiSelectionActive(false)
    applySelection([id], id)
  }

  /**
   * 清空画布中的所有节点选中状态。
   */
  function clearSelection() {
    setMultiSelectionActive(false)
    applySelection([])
  }

  return {
    activeNode,
    panelConfig,
    nodePresets,
    hasMultiSelection,
    applySelection,
    applyNodeSelectionChanges,
    setMultiSelectionActive,
    toggleNodeSelection,
    setPrimarySelectedNode,
    selectNode,
    clearSelection,
  }
}
