/**
 * 画布文档编辑模块，负责节点/边新增、连接、删除、引用移除和节点数据更新。
 */
import type { Connection } from '@vue-flow/core'
import { NODE_PRESETS } from '@/constants/nodePresets'
import { DEFAULT_NODE_BODY_SIZE } from '@/constants/nodeStyles'
import { getConnectedNodePosition } from '@/utils/nodeLayout'
import { removePromptNodeReferences } from '@/utils/promptReferences'
import type {
  AiFlowNode,
  AiNodeData,
  CanvasEdge,
  ImageAspectRatio,
  NodePreset,
} from '@/types/canvas'
import type { StoreValue } from './context'
import type { CanvasHistoryApi } from './history'
import type { SyncableEdge } from './types'

/**
 * 画布文档编辑模块依赖的外部上下文与同步、历史 API。
 */
interface CanvasDocumentDeps {
  /** 画布节点列表 */
  nodes: StoreValue<AiFlowNode[]>
  /** 画布连接线（边）列表 */
  edges: StoreValue<CanvasEdge[]>
  /** 当前主选中节点 ID */
  selectedNodeId: StoreValue<string | null>
  /** 当前选中的所有节点 ID 集合 */
  selectedNodeIds: StoreValue<Set<string>>
  /** 当前激活（主焦点）的节点 */
  activeNode: StoreValue<AiFlowNode | undefined>
  /** 画布历史管理器 API */
  history: CanvasHistoryApi
  /** 生成 UUID 的工具 */
  createUuid: () => string
  /** 节点选中状态应用回调 */
  applySelection: (ids: Iterable<string>, primaryId?: string | null) => void
  /** 多选状态控制回调 */
  setMultiSelectionActive: (active: boolean) => void
  /** 节点选中控制回调 */
  selectNode: (id: string) => void
  /** 同步队列中追踪节点创建的动作 */
  trackNodeCreate: (node: AiFlowNode) => void
  /** 同步队列中追踪节点更新的动作 */
  trackNodeUpdate: (node: AiFlowNode) => void
  /** 同步队列中追踪边创建的动作 */
  trackEdgeCreate: (edge: SyncableEdge) => void
  /** 同步队列中标记节点删除的动作 */
  markNodesRemoved: (ids: string[]) => void
  /** 同步队列中标记边删除的动作 */
  markEdgesRemoved: (edgesToRemove: SyncableEdge[]) => string[]
}

interface CanvasClipboardSnapshot {
  nodes: AiFlowNode[]
  edges: CanvasEdge[]
}

const PASTE_GROUP_GAP = 96

/**
 * 创建画布文档图元编辑子模块。
 * 
 * @param deps 依赖项
 */
export function createCanvasDocument(deps: CanvasDocumentDeps) {
  let clipboardSnapshot: CanvasClipboardSnapshot | null = null
  let pasteCount = 0

  function cloneNode(node: AiFlowNode): AiFlowNode {
    return JSON.parse(JSON.stringify(node)) as AiFlowNode
  }

  function cloneEdge(edge: CanvasEdge): CanvasEdge {
    return JSON.parse(JSON.stringify(edge)) as CanvasEdge
  }

  function clearEdgeSelection(edge: CanvasEdge): CanvasEdge {
    delete (edge as CanvasEdge & { selected?: boolean }).selected
    return edge
  }

  function getNodeVisualWidth(node: AiFlowNode) {
    const defaultSize = DEFAULT_NODE_BODY_SIZE[node.data.kind]
    return Math.max(node.data.mediaSize?.width ?? defaultSize.width, defaultSize.width)
  }

  function getClipboardPasteOffset(snapshot: CanvasClipboardSnapshot) {
    const left = Math.min(...snapshot.nodes.map(node => node.position.x))
    const right = Math.max(...snapshot.nodes.map(node => node.position.x + getNodeVisualWidth(node)))
    const width = right - left

    return {
      x: (width + PASTE_GROUP_GAP) * pasteCount,
      y: 0,
    }
  }

  /**
   * 内部方法：构建一个符合前端 Vue-Flow 定义的 AI 节点对象。
   * 
   * @param preset 节点预设配置（决定节点种类 kind 和初始数据）
   * @param position 节点在画布上的坐标
   * @returns 初始化的节点对象
   */
  function createNode(preset: NodePreset, position: { x: number; y: number }): AiFlowNode {
    return {
      id: deps.createUuid(),
      type: 'ai',
      position,
      data: {
        kind: preset.key,
        ...preset.data,
      },
    }
  }

  /**
   * 内部方法：执行添加新节点的核心逻辑（不包含历史包装）。
   * 
   * @param preset 节点预设配置
   * @param position 节点可选坐标（如果不传则采用瀑布流偏移自动排版）
   * @returns 创建完成的节点
   */
  function addNodeCore(preset: NodePreset, position?: { x: number; y: number }) {
    if (preset.key === 'playlist') return
    const offset = deps.nodes.value.length * 50
    const pos = position ?? { x: 200 + offset, y: 150 + offset }
    const node = createNode(preset, pos)
    deps.nodes.value.push(node)
    deps.nodes.value.forEach(n => {
      n.selected = n.id === node.id
    })
    deps.selectNode(node.id)
    deps.trackNodeCreate(node)
    return node
  }

  /**
   * 向画布添加一个新节点（包装了撤销/重做历史记录）。
   * 
   * @param preset 节点预设
   * @param position 画布坐标位置
   * @returns 创建完成的节点
   */
  function addNode(preset: NodePreset, position?: { x: number; y: number }) {
    if (deps.history.isHistoryPaused()) return addNodeCore(preset, position)
    return deps.history.withHistory('添加节点', () => addNodeCore(preset, position))
  }

  /**
   * 在特定坐标处添加一个新节点，并与已有的某节点建立连接线关系。
   * 
   * @param preset 新节点的类型预设
   * @param position 新节点的画布坐标
   * @param from 连线起始信息（包含源节点 ID 和连接手柄类型）
   * @returns 新创建的节点
   */
  function addNodeConnectedAtPosition(
    preset: NodePreset,
    position: { x: number; y: number },
    from: { nodeId: string; handleType: 'source' | 'target' },
  ) {
    if (preset.key === 'playlist') return
    return deps.history.withHistory('添加并连接节点', () => {
      const node = addNodeCore(preset, position)
      if (!node) return
      if (from.handleType === 'source') {
        connectCore({ source: from.nodeId, target: node.id })
      } else {
        connectCore({ source: node.id, target: from.nodeId })
      }
      return node
    })
  }

  /**
   * 添加一个新节点，并自动连接到指定节点的下游（自动计算节点间的间距和排版位置）。
   * 
   * @param preset 节点预设
   * @param from 连接来源节点
   * @returns 新创建的节点
   */
  function addConnectedNode(preset: NodePreset, from: { nodeId: string; handleType: 'source' | 'target' }) {
    if (preset.key === 'playlist') return
    const sourceNode = deps.nodes.value.find(n => n.id === from.nodeId)
    if (!sourceNode?.data) return addNode(preset)

    const position = getConnectedNodePosition(sourceNode.position, sourceNode, preset.key, from.handleType)
    return addNodeConnectedAtPosition(preset, position, from)
  }

  /**
   * 添加一个默认类型的节点到画布中（文本节点）。
   */
  function addDefaultNode() {
    addNode(NODE_PRESETS[0]!)
  }

  /**
   * 内部方法：执行边连接的核心逻辑（不包含历史包装）。
   * 
   * @param params 连线的参数
   */
  function connectCore(params: Connection) {
    if (!params.source || !params.target) return
    const exists = deps.edges.value.some(e => e.source === params.source && e.target === params.target)
    if (exists) return
    const edge = {
      id: deps.createUuid(),
      source: params.source,
      target: params.target,
      animated: true,
    }
    deps.edges.value.push(edge)
    deps.trackEdgeCreate(edge)
  }

  /**
   * 在两个节点间建立一条连接线关系（带历史撤销支持）。
   * 
   * @param params 连线的参数（包含 source 节点 ID 和 target 节点 ID）
   */
  function connect(params: Connection) {
    if (deps.history.isHistoryPaused()) return connectCore(params)
    return deps.history.withHistory('连接节点', () => connectCore(params))
  }

  /**
   * 删除当前选中的所有画布节点（同时会自动清理与这些节点相连的所有连接线）。
   */
  function deleteSelectedNodes() {
    const ids = [...deps.selectedNodeIds.value]
    if (ids.length === 0 && deps.selectedNodeId.value) ids.push(deps.selectedNodeId.value)
    const idsToDelete = [...new Set(ids)].filter(id => deps.nodes.value.some(node => node.id === id))
    if (idsToDelete.length === 0) return

    return deps.history.withHistory('删除节点', () => {
      const removed = new Set(idsToDelete)
      const removedEdges = (deps.edges.value as unknown as SyncableEdge[]).filter(
        edge => removed.has(edge.source) || removed.has(edge.target),
      )

      deps.nodes.value = deps.nodes.value.filter(node => !removed.has(node.id))
      const nextEdges = (deps.edges.value as unknown as SyncableEdge[]).filter(
        edge => !removed.has(edge.source) && !removed.has(edge.target),
      )
      deps.edges.value = nextEdges as unknown as CanvasEdge[]
      deps.markNodesRemoved(idsToDelete)
      deps.markEdgesRemoved(removedEdges)
    })
  }

  /**
   * 复制当前选中的节点及这些节点之间的内部连线到画布内存剪贴板。
   *
   * @returns 是否成功复制了至少一个节点
   */
  function copySelectedNodes() {
    const ids = [...deps.selectedNodeIds.value]
    if (ids.length === 0 && deps.selectedNodeId.value) ids.push(deps.selectedNodeId.value)
    const selectedIds = new Set(ids)
    const selectedNodes = deps.nodes.value.filter(node => selectedIds.has(node.id))
    if (selectedNodes.length === 0) return false

    clipboardSnapshot = {
      nodes: selectedNodes.map(node => ({
        ...cloneNode(node),
        selected: false,
      })),
      edges: deps.edges.value
        .filter(edge => selectedIds.has(edge.source) && selectedIds.has(edge.target))
        .map(edge => clearEdgeSelection(cloneEdge(edge))),
    }
    pasteCount = 0
    return true
  }

  /**
   * 将画布内存剪贴板中的节点粘贴为一组新节点，并复制选区内部连线。
   *
   * @returns 粘贴生成的新节点列表
   */
  function pasteCopiedNodes() {
    if (!clipboardSnapshot || clipboardSnapshot.nodes.length === 0) return []
    const snapshot = clipboardSnapshot

    return deps.history.withHistory('粘贴节点', () => {
      pasteCount += 1
      const offset = getClipboardPasteOffset(snapshot)
      const idMap = new Map<string, string>()

      const pastedNodes = snapshot.nodes.map(original => {
        const nextId = deps.createUuid()
        idMap.set(original.id, nextId)

        const node = cloneNode(original)
        node.id = nextId
        node.position = {
          x: original.position.x + offset.x,
          y: original.position.y + offset.y,
        }
        node.selected = true
        if (node.data.status === 'loading') {
          node.data.status = 'idle'
          node.data.errorMessage = undefined
        }
        return node
      })

      const pastedEdges = snapshot.edges
        .map(original => {
          const source = idMap.get(original.source)
          const target = idMap.get(original.target)
          if (!source || !target) return null

          const edge = cloneEdge(original)
          edge.id = deps.createUuid()
          edge.source = source
          edge.target = target
          return clearEdgeSelection(edge)
        })
        .filter((edge): edge is CanvasEdge => Boolean(edge))

      deps.nodes.value.forEach(node => {
        node.selected = false
      })
      deps.nodes.value.push(...pastedNodes)
      deps.edges.value.push(...pastedEdges)

      pastedNodes.forEach(deps.trackNodeCreate)
      pastedEdges.forEach(edge => deps.trackEdgeCreate(edge as unknown as SyncableEdge))

      const pastedIds = pastedNodes.map(node => node.id)
      deps.setMultiSelectionActive(pastedIds.length > 1)
      deps.applySelection(pastedIds, pastedIds.at(-1) ?? null)

      return pastedNodes
    }) ?? []
  }

  /**
   * 移除目标节点与其指定的上游节点之间的连接线，同时自动清除目标节点中对上游引用的 Token（如 Prompt 里的引用标签）。
   * 
   * @param targetId 目标节点 ID (下游)
   * @param sourceId 源节点 ID (上游)
   */
  function removeUpstreamAttachment(targetId: string, sourceId: string) {
    return deps.history.withHistory('移除上游引用', () => {
      const removedEdges: SyncableEdge[] = []
      const edgeList = deps.edges.value as unknown as SyncableEdge[]

      for (let index = edgeList.length - 1; index >= 0; index -= 1) {
        const edge = edgeList[index]
        if (!edge) continue
        if (edge.source === sourceId && edge.target === targetId) {
          removedEdges.push(edge)
          edgeList.splice(index, 1)
        }
      }
      if (removedEdges.length === 0) return

      deps.markEdgesRemoved(removedEdges)
      const targetNode = deps.nodes.value.find(node => node.id === targetId)
      if (targetNode) {
        const prompt = removePromptNodeReferences(targetNode.data.prompt ?? '', sourceId)
        if (prompt !== targetNode.data.prompt) patchNodeData(targetId, { prompt })
      }
    })
  }

  /**
   * 查询指定节点在画布上是否含有任意边相连。
   * 
   * @param nodeId 节点 ID
   */
  function isNodeConnected(nodeId: string): boolean {
    return deps.edges.value.some(e => e.source === nodeId || e.target === nodeId)
  }

  /**
   * 增量更新（Patch）指定节点的业务数据，并自动触发同步队列机制。
   * 
   * @param id 节点 ID
   * @param patch 待合并的数据补丁
   */
  function patchNodeData(id: string, patch: Partial<AiNodeData>) {
    const node = deps.nodes.value.find(n => n.id === id)
    if (!node?.data) return
    Object.assign(node.data, patch)
    deps.trackNodeUpdate(node)
  }

  /**
   * 修改当前主聚焦节点的提示词 (Prompt)，支持同名 Key 历史合并。
   * 
   * @param value 新提示词内容
   */
  function updateActivePrompt(value: string) {
    const node = deps.activeNode.value
    if (!node) return
    return deps.history.withHistory(
      '修改提示词',
      () => patchNodeData(node.id, { prompt: value }),
      { mergeKey: `prompt:${node.id}` },
    )
  }

  /**
   * 修改指定节点的文本框内容 (Content)，常用于纯文本类型节点。
   * 
   * @param id 节点 ID
   * @param value 新文本内容
   */
  function updateNodeContent(id: string, value: string) {
    return deps.history.withHistory(
      '修改文本内容',
      () => patchNodeData(id, { content: value }),
      { mergeKey: `content:${id}` },
    )
  }

  /**
   * 修改当前主聚焦节点的图像输出纵横比例 (aspectRatio)。
   * 
   * @param value 新比例值 (如 1:1, 16:9 等)
   */
  function updateActiveAspectRatio(value: ImageAspectRatio) {
    const node = deps.activeNode.value
    if (!node || node.data.kind !== 'image') return
    return deps.history.withHistory(
      '修改图片比例',
      () => patchNodeData(node.id, { aspectRatio: value }),
      { mergeKey: `aspect-ratio:${node.id}` },
    )
  }

  return {
    addNode,
    addConnectedNode,
    addNodeConnectedAtPosition,
    addDefaultNode,
    connect,
    deleteSelectedNodes,
    copySelectedNodes,
    pasteCopiedNodes,
    removeUpstreamAttachment,
    isNodeConnected,
    patchNodeData,
    updateNodeContent,
    updateActivePrompt,
    updateActiveAspectRatio,
  }
}
