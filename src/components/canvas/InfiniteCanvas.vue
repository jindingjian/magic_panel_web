<template>
  <div ref="canvasRoot" class="relative h-full w-full">
    <VueFlow
      v-model:nodes="nodes"
      v-model:edges="edges"
      class="canvas-flow h-full w-full bg-canvas-bg"
      :class="{ 'canvas-flow--context-picking': props.contextPicking }"
      :min-zoom="0.1"
      :max-zoom="2"
      :delete-key-code="null"
      :selection-key-code="true"
      :selection-mode="SelectionMode.Partial"
      :connect-on-click="false"
      :pan-on-drag="[1]"
      :pan-on-scroll="true"
      :pan-on-scroll-mode="PanOnScrollMode.Free"
      :zoom-on-scroll="false"
      :zoom-on-pinch="true"
      :zoom-on-double-click="false"
      elevate-nodes-on-select
      fit-view-on-init
      @connect="onConnect"
      @connect-start="onConnectStart"
      @connect-end="onConnectEnd"
      @click.capture="onCanvasClickCapture"
      @nodes-change="onNodesChange"
      @edges-change="onEdgesChange"
      @pane-click="onPaneClick"
      @pane-context-menu="onPaneContextMenu"
      @pane-ready="onPaneReady"
      @selection-start="onSelectionStart"
      @selection-end="onSelectionEnd"
      @node-click="onNodeClick"
      @node-drag-start="onNodeDragStart"
      @node-drag="onNodeDrag"
      @node-drag-stop="onNodeDragStop"
      @viewport-change="onViewportChange"
    >
      <Background variant="dots" pattern-color="#2a2a2e" :gap="24" :size="1.5" />
      <MiniMap
        position="bottom-left"
        class="canvas-minimap"
        mask-color="rgba(143, 168, 255, 0.16)"
        mask-stroke-color="rgba(143, 168, 255, 0.45)"
        :mask-stroke-width="1"
        node-color="#3f3f46"
        node-stroke-color="#71717a"
      />
      <Controls position="bottom-left" class="canvas-controls !left-[212px]" />

      <template #node-ai="nodeProps">
        <AiNode
          v-bind="nodeProps"
          @media-upload="onMediaUpload"
          @split-and-upload="onSplitAndUpload"
          @clip-video="onClipVideo"
        />
      </template>
    </VueFlow>

    <div
      v-if="showEmptyViewportHint"
      class="pointer-events-auto absolute bottom-5 left-1/2 z-[70] flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-3 rounded-full border border-white/10 bg-black/82 px-4 py-2 text-white shadow-[0_14px_34px_rgba(0,0,0,0.42)] backdrop-blur-md"
      role="status"
      aria-live="polite"
    >
      <span class="truncate text-xs font-semibold text-white/86">
        当前视窗没有节点，可点击按钮快速回到内容区域
      </span>
      <button
        type="button"
        class="h-8 shrink-0 rounded-xl bg-emerald-400 px-4 text-xs font-bold text-black transition hover:bg-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-200"
        @click="returnToLastNode"
      >
        回到节点
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { PanOnScrollMode, SelectionMode, VueFlow } from '@vue-flow/core'
import { Background } from '@vue-flow/background'
import { MiniMap } from '@vue-flow/minimap'
import { Controls } from '@vue-flow/controls'
import type { Connection, EdgeChange, NodeChange, NodeDragEvent, NodeMouseEvent, VueFlowStore } from '@vue-flow/core'
import AiNode from '@/components/canvas/AiNode.vue'
import { useSelectionHighlight } from '@/composables/useSelectionHighlight'
import type { HandleConnectFrom } from '@/composables/useCanvasContextMenu'
import { DEFAULT_NODE_BODY_SIZE } from '@/constants/nodeStyles'
import { useCanvasStore } from '@/stores/canvas'
import { getConnectedNodePosition } from '@/utils/nodeLayout'
import type { AiFlowNode, CanvasEdge, MediaSplitGridSize, NodePreset, VideoClipRange } from '@/types/canvas'

const HANDLE_CLICK_THRESHOLD = 5
const EMPTY_VIEWPORT_HINT_DELAY_MS = 2000
const NODE_HEADER_HEIGHT = 24
const VIEWPORT_ADD_OFFSETS = [
  { x: 0, y: 0 },
  { x: 32, y: 32 },
  { x: 64, y: 64 },
  { x: 96, y: 32 },
] as const

const nodes = defineModel<AiFlowNode[]>('nodes', { required: true })
const edges = defineModel<CanvasEdge[]>('edges', { required: true })

const props = withDefaults(defineProps<{
  contextPicking?: boolean
}>(), {
  contextPicking: false,
})

const canvasStore = useCanvasStore()
const canvasRoot = ref<HTMLElement | null>(null)
const flowInstance = shallowRef<VueFlowStore | null>(null)
const showEmptyViewportHint = ref(false)
const { syncHighlight } = useSelectionHighlight(nodes, edges)

let pendingHandleConnect: (HandleConnectFrom & { x: number; y: number }) | null = null
let connectionMade = false
let draggedNodeIds: string[] = []
let draggedNodeMoved = false
let viewportAddIndex = 0
let commitNodeDragHistory: (() => void) | null = null
let lastCreatedNodeId: string | null = null
let emptyViewportHintTimer: ReturnType<typeof setTimeout> | null = null

const emit = defineEmits<{
  connect: [params: Connection]
  'pane-interaction': []
  'pane-context-menu': [payload: { x: number; y: number }]
  'handle-add-menu': [payload: { x: number; y: number; connectFrom: HandleConnectFrom }]
  'schedule-panel': []
  'node-dragging-change': [dragging: boolean]
  'media-upload': [payload: { nodeId: string; file: File }]
  'split-and-upload': [payload: { nodeId: string; size: MediaSplitGridSize }]
  'clip-video': [payload: { nodeId: string; range: VideoClipRange }]
  'pick-context-node': [node: AiFlowNode]
}>()

function onPaneReady(instance: VueFlowStore) {
  flowInstance.value = instance
}

function normalizeHighlightTarget(target?: string | Iterable<string> | null): string[] {
  if (target === undefined) return [...canvasStore.selectedNodeIds]
  if (target === null) return []
  if (typeof target === 'string') return [target]
  return [...target]
}

function applyHighlight(target?: string | Iterable<string> | null) {
  const ids = normalizeHighlightTarget(target)
  nextTick(() => {
    syncHighlight(ids)
    nextTick(() => syncHighlight(ids))
  })
}

function screenToFlow(clientX: number, clientY: number) {
  return (
    flowInstance.value?.screenToFlowCoordinate({ x: clientX, y: clientY }) ?? {
      x: clientX,
      y: clientY,
    }
  )
}

function getViewportNodePosition(preset: NodePreset) {
  const rect = canvasRoot.value?.getBoundingClientRect()
  if (!rect) return null

  const center = screenToFlow(rect.left + rect.width / 2, rect.top + rect.height / 2)
  const size = DEFAULT_NODE_BODY_SIZE[preset.key]
  const offset = VIEWPORT_ADD_OFFSETS[viewportAddIndex % VIEWPORT_ADD_OFFSETS.length]
  viewportAddIndex += 1

  return {
    x: center.x - size.width / 2 + offset.x,
    y: center.y - size.height / 2 + offset.y,
  }
}

function rememberCreatedNode(node?: AiFlowNode) {
  if (node) lastCreatedNodeId = node.id
}

function addNodeInViewport(preset: NodePreset) {
  const position = getViewportNodePosition(preset) ?? undefined
  const node = canvasStore.addNode(preset, position)
  if (!node) return
  rememberCreatedNode(node)
  applyHighlight(node.id)
  emit('schedule-panel')
  showEmptyViewportHint.value = false
  return node
}

function addNodeAtScreen(preset: NodePreset, clientX: number, clientY: number) {
  const flowPosition = screenToFlow(clientX, clientY)
  const node = canvasStore.addNode(preset, flowPosition)
  if (!node) return
  rememberCreatedNode(node)
  applyHighlight(node.id)
  emit('schedule-panel')
  showEmptyViewportHint.value = false
  return node
}

function addNodeConnected(preset: NodePreset, connectFrom: HandleConnectFrom) {
  if (preset.key === 'playlist') return
  const sourceNode = nodes.value.find(n => n.id === connectFrom.nodeId)

  if (sourceNode?.data) {
    const position = getConnectedNodePosition(
      sourceNode.position,
      sourceNode,
      preset.key,
      connectFrom.handleType,
    )
    const node = canvasStore.addNodeConnectedAtPosition(preset, position, connectFrom)
    if (!node) return
    rememberCreatedNode(node)
    applyHighlight(node.id)
    emit('schedule-panel')
    showEmptyViewportHint.value = false
    return node
  } else {
    const node = canvasStore.addNode(preset)
    if (!node) return
    rememberCreatedNode(node)
    applyHighlight(node.id)
    emit('schedule-panel')
    showEmptyViewportHint.value = false
    return node
  }
}

function getVisibleNodeElements() {
  const root = canvasRoot.value
  if (!root) return []
  return [...root.querySelectorAll<HTMLElement>('.vue-flow__node')]
}

function isElementInViewport(element: HTMLElement, rootRect: DOMRect) {
  const rect = element.getBoundingClientRect()
  return (
    rect.right > rootRect.left &&
    rect.left < rootRect.right &&
    rect.bottom > rootRect.top &&
    rect.top < rootRect.bottom
  )
}

function hasNodeInCurrentViewport() {
  const root = canvasRoot.value
  if (!root || nodes.value.length === 0) return true
  const rootRect = root.getBoundingClientRect()
  return getVisibleNodeElements().some(element => isElementInViewport(element, rootRect))
}

function clearEmptyViewportHintTimer() {
  if (!emptyViewportHintTimer) return
  clearTimeout(emptyViewportHintTimer)
  emptyViewportHintTimer = null
}

function updateEmptyViewportHint() {
  showEmptyViewportHint.value = nodes.value.length > 0 && !hasNodeInCurrentViewport()
}

function scheduleEmptyViewportCheck() {
  clearEmptyViewportHintTimer()
  showEmptyViewportHint.value = false
  emptyViewportHintTimer = setTimeout(() => {
    emptyViewportHintTimer = null
    updateEmptyViewportHint()
  }, EMPTY_VIEWPORT_HINT_DELAY_MS)
}

function getLastNode() {
  if (lastCreatedNodeId) {
    const remembered = nodes.value.find(node => node.id === lastCreatedNodeId)
    if (remembered) return remembered
  }
  return nodes.value.at(-1)
}

function getNodeCenter(node: AiFlowNode) {
  const size = node.data.mediaSize ?? DEFAULT_NODE_BODY_SIZE[node.data.kind]
  return {
    x: node.position.x + size.width / 2,
    y: node.position.y + (size.height + NODE_HEADER_HEIGHT) / 2,
  }
}

async function returnToLastNode() {
  const node = getLastNode()
  const instance = flowInstance.value
  if (!node || !instance) return

  const center = getNodeCenter(node)
  const zoom = Math.max(0.45, Math.min(instance.getViewport().zoom || 1, 1.2))
  await instance.setCenter(center.x, center.y, {
    zoom,
    duration: 420,
  })
  canvasStore.selectNode(node.id)
  applyHighlight(node.id)
  showEmptyViewportHint.value = false
  clearEmptyViewportHintTimer()
  emit('schedule-panel')
}

function onConnectStart(params: {
  event?: MouseEvent | TouchEvent
  nodeId?: string
  handleType?: 'source' | 'target'
}) {
  connectionMade = false
  const event = params.event
  if (!params.nodeId || !params.handleType || !event || !('clientX' in event)) return

  pendingHandleConnect = {
    nodeId: params.nodeId,
    handleType: params.handleType,
    x: event.clientX,
    y: event.clientY,
  }
}

function isHandleEvent(event: MouseEvent | TouchEvent) {
  const target = event.target as HTMLElement | null
  return Boolean(target?.closest?.('.vue-flow__handle'))
}

function onConnectEnd(event?: MouseEvent | TouchEvent) {
  const pending = pendingHandleConnect
  pendingHandleConnect = null

  if (!pending || connectionMade || !event || !('clientX' in event)) return

  const dx = Math.abs(event.clientX - pending.x)
  const dy = Math.abs(event.clientY - pending.y)
  if (dx >= HANDLE_CLICK_THRESHOLD || dy >= HANDLE_CLICK_THRESHOLD) return

  canvasStore.clearSelection()
  applyHighlight(null)
  emit('handle-add-menu', {
    x: event.clientX,
    y: event.clientY,
    connectFrom: {
      nodeId: pending.nodeId,
      handleType: pending.handleType,
    },
  })
}

function onConnect(params: Connection) {
  connectionMade = true
  emit('connect', params)
  if (canvasStore.selectedNodeId) {
    applyHighlight()
  }
}

function onMediaUpload(payload: { nodeId: string; file: File }) {
  emit('media-upload', payload)
}

function onSplitAndUpload(payload: { nodeId: string; size: MediaSplitGridSize }) {
  emit('split-and-upload', payload)
}

function onClipVideo(payload: { nodeId: string; range: VideoClipRange }) {
  emit('clip-video', payload)
}

function onNodesChange(changes: NodeChange[]) {
  const selectionChanges = changes.filter(
    (change): change is Extract<NodeChange, { type: 'select' }> => change.type === 'select',
  )
  const removedIds = changes
    .filter((change): change is Extract<NodeChange, { type: 'remove' }> => change.type === 'remove')
    .map(change => change.id)

  if (selectionChanges.length > 0) {
    canvasStore.applyNodeSelectionChanges(selectionChanges)
    applyHighlight()
    emit('schedule-panel')
  }

  if (removedIds.length > 0) {
    canvasStore.markNodesRemoved(removedIds)
    applyHighlight()
    emit('schedule-panel')
  }

  if (nodes.value.length === 0) {
    showEmptyViewportHint.value = false
    clearEmptyViewportHintTimer()
  }
}

function onEdgesChange(changes: EdgeChange[]) {
  const removedEdges = changes
    .filter((change): change is Extract<EdgeChange, { type: 'remove' }> => change.type === 'remove')
    .map(change => ({
      id: change.id,
      source: change.source,
      target: change.target,
    }))

  if (removedEdges.length > 0) {
    canvasStore.markEdgesRemoved(removedEdges)
  }
}

function onPaneClick() {
  canvasStore.clearSelection()
  applyHighlight(null)
  emit('pane-interaction')
}

function onPaneContextMenu(event: MouseEvent) {
  event.preventDefault()
  canvasStore.clearSelection()
  applyHighlight(null)
  emit('pane-context-menu', { x: event.clientX, y: event.clientY })
}

function onCanvasClickCapture(event: MouseEvent) {
  const target = event.target as HTMLElement | null
  if (!target?.closest?.('.vue-flow__nodesselection-rect')) return
  if (isMultiSelectEvent(event)) return
  if (canvasStore.selectedNodeIds.size !== 1) return

  canvasStore.setMultiSelectionActive(false)
  applyHighlight()
  emit('schedule-panel')
}

function onSelectionStart() {
  canvasStore.setMultiSelectionActive(true)
  emit('schedule-panel')
}

function onSelectionEnd() {
  emit('schedule-panel')
}

function onNodeClick(event: NodeMouseEvent) {
  if (event.event && isHandleEvent(event.event)) return
  if (props.contextPicking) {
    event.event?.preventDefault()
    event.event?.stopPropagation()
    emit('pick-context-node', event.node as AiFlowNode)
    return
  }
  if (!isMultiSelectEvent(event.event)) {
    canvasStore.selectNode(event.node.id)
    applyHighlight(event.node.id)
  } else {
    canvasStore.setMultiSelectionActive(true)
    applyHighlight()
  }
  emit('schedule-panel')
}

function onNodeDragStart(event: NodeDragEvent) {
  draggedNodeIds = event.nodes.length > 0 ? event.nodes.map(node => node.id) : [event.node.id]
  draggedNodeMoved = false
  commitNodeDragHistory = canvasStore.recordHistory('移动节点')
  if (canvasStore.selectedNodeIds.has(event.node.id)) {
    canvasStore.setPrimarySelectedNode(event.node.id)
    applyHighlight()
  } else {
    canvasStore.selectNode(event.node.id)
    applyHighlight(event.node.id)
  }
  emit('node-dragging-change', true)
  emit('schedule-panel')
}

function onNodeDrag(event: NodeDragEvent) {
  draggedNodeMoved = true
  if (!canvasStore.selectedNodeIds.has(event.node.id)) {
    canvasStore.selectNode(event.node.id)
    applyHighlight(event.node.id)
  }
  emit('node-dragging-change', true)
  emit('schedule-panel')
}

function onNodeDragStop() {
  const draggedIds = [...new Set(draggedNodeIds)]
  const clickedSingleSelectedNode = !draggedNodeMoved && draggedIds.length === 1 && canvasStore.selectedNodeIds.size === 1

  if (clickedSingleSelectedNode) {
    canvasStore.setMultiSelectionActive(false)
    applyHighlight(draggedIds[0])
  }

  if (draggedNodeIds.length > 0) {
    for (const id of draggedIds) {
      canvasStore.syncNodePosition(id)
    }
    if (draggedNodeMoved) {
      commitNodeDragHistory?.()
    }
    draggedNodeIds = []
  }
  draggedNodeMoved = false
  commitNodeDragHistory = null
  emit('node-dragging-change', false)
  emit('schedule-panel')
}

function isMultiSelectEvent(event: MouseEvent | TouchEvent) {
  return event.metaKey || event.ctrlKey
}

function onViewportChange() {
  emit('schedule-panel')
  scheduleEmptyViewportCheck()
}

watch(
  () => nodes.value.map(node => `${node.id}:${node.position.x}:${node.position.y}`).join('|'),
  () => {
    if (!lastCreatedNodeId && nodes.value.length > 0) {
      lastCreatedNodeId = nodes.value.at(-1)?.id ?? null
    }
    if (nodes.value.length === 0) {
      lastCreatedNodeId = null
      showEmptyViewportHint.value = false
      clearEmptyViewportHintTimer()
    }
  },
  { flush: 'post' },
)

onBeforeUnmount(() => {
  clearEmptyViewportHintTimer()
})

defineExpose({ addNodeAtScreen, addNodeConnected, addNodeInViewport })
</script>
