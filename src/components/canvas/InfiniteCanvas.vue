<template>
  <div ref="canvasRoot" class="h-full w-full">
    <VueFlow
      v-model:nodes="nodes"
      v-model:edges="edges"
      class="canvas-flow h-full w-full bg-canvas-bg"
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
      @viewport-change="emitSchedulePanel"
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
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref, shallowRef } from 'vue'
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
const VIEWPORT_ADD_OFFSETS = [
  { x: 0, y: 0 },
  { x: 32, y: 32 },
  { x: 64, y: 64 },
  { x: 96, y: 32 },
] as const

const nodes = defineModel<AiFlowNode[]>('nodes', { required: true })
const edges = defineModel<CanvasEdge[]>('edges', { required: true })

const canvasStore = useCanvasStore()
const canvasRoot = ref<HTMLElement | null>(null)
const flowInstance = shallowRef<VueFlowStore | null>(null)
const { syncHighlight } = useSelectionHighlight(nodes, edges)

let pendingHandleConnect: (HandleConnectFrom & { x: number; y: number }) | null = null
let connectionMade = false
let draggedNodeIds: string[] = []
let draggedNodeMoved = false
let viewportAddIndex = 0
let commitNodeDragHistory: (() => void) | null = null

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

function addNodeInViewport(preset: NodePreset) {
  const position = getViewportNodePosition(preset) ?? undefined
  const node = canvasStore.addNode(preset, position)
  if (!node) return
  applyHighlight(node.id)
  emit('schedule-panel')
  return node
}

function addNodeAtScreen(preset: NodePreset, clientX: number, clientY: number) {
  const flowPosition = screenToFlow(clientX, clientY)
  const node = canvasStore.addNode(preset, flowPosition)
  if (!node) return
  applyHighlight(node.id)
  emit('schedule-panel')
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
    applyHighlight(node.id)
    emit('schedule-panel')
    return node
  } else {
    const node = canvasStore.addNode(preset)
    if (!node) return
    applyHighlight(node.id)
    emit('schedule-panel')
    return node
  }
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

function emitSchedulePanel() {
  emit('schedule-panel')
}

defineExpose({ addNodeAtScreen, addNodeConnected, addNodeInViewport })
</script>
