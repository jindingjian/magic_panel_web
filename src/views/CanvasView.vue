<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import { useRoute } from 'vue-router'
import { MessageCircle } from 'lucide-vue-next'
import { useCanvasStore } from '@/stores/canvas'
import { useCanvasLayoutStore } from '@/stores/canvasLayout'
import { getNodePrompt } from '@/utils/nodeText'
import { getPrimaryMediaUpload, getPrimaryMediaUrl } from '@/utils/nodeMedia'
import { getNodeAttachment, getUpstreamNodeAttachments } from '@/utils/nodeGraph'
import { useNodePanel } from '@/composables/useNodePanel'
import { useMediaUploadButton } from '@/composables/useMediaUploadButton'
import { useCanvasContextMenu } from '@/composables/useCanvasContextMenu'
import type { HandleConnectFrom } from '@/composables/useCanvasContextMenu'
import CanvasToolbar from '@/components/canvas/CanvasToolbar.vue'
import InfiniteCanvas from '@/components/canvas/InfiniteCanvas.vue'
import NodeInputPanel from '@/components/canvas/NodeInputPanel.vue'
import MediaUploadButton from '@/components/canvas/MediaUploadButton.vue'
import CanvasContextMenu from '@/components/canvas/CanvasContextMenu.vue'
import ChatView from './canvasChat/ChatView.vue'
import type { ChatContextNode } from '@/types/chat'
import type { AiFlowNode, ImageAspectRatio, NodePreset, MediaSplitGridSize, VideoClipRange } from '@/types/canvas'

const route = useRoute()
const canvasStore = useCanvasStore()
const layoutStore = useCanvasLayoutStore()
const canvasRef = useTemplateRef('canvasRef')
const isResizing = ref(false)
const isNodeDragging = ref(false)
const isCanvasContextPicking = ref(false)
const chatContextNodes = ref<ChatContextNode[]>([])

type UploadNoticeStatus = 'uploading' | 'success' | 'error'

const uploadNotice = ref<{ status: UploadNoticeStatus; message: string } | null>(null)
let uploadNoticeTimer: ReturnType<typeof setTimeout> | null = null
let uploadNoticeSeq = 0

const chatPanelStyle = computed(() => ({
  width: `${layoutStore.clampedChatPanelWidth}px`,
}))

const canvasStyle = computed(() => ({
  backgroundColor: layoutStore.canvasBackground,
}))

const activeNode = computed(() => canvasStore.activeNode)
const activeEditableNode = computed(() => {
  if (canvasStore.hasMultiSelection) return undefined
  return activeNode.value
})
const activePrompt = computed(() => getNodePrompt(activeEditableNode.value?.data))
const activeKind = computed(() => activeEditableNode.value?.data?.kind ?? 'text')
const activeAspectRatio = computed(() => activeEditableNode.value?.data?.aspectRatio ?? '1:1')
const activeErrorMessage = computed(() => activeEditableNode.value?.data?.errorMessage ?? '')

const upstreamAttachments = computed(() => {
  const node = activeEditableNode.value
  if (!node) return []
  return getUpstreamNodeAttachments(node.id, canvasStore.nodes, canvasStore.edges)
})

const showInputPanel = computed(() => {
  if (canvasStore.hasMultiSelection) return false
  if (isNodeDragging.value) return false
  const node = activeEditableNode.value
  if (!node?.data) return false
  if (node.data.kind === 'video' && getPrimaryMediaUrl(node.data)) return false
  return true
})

const showMediaUpload = computed(() => {
  if (canvasStore.hasMultiSelection) return false
  const node = activeEditableNode.value
  if (!node) return false
  const kind = node.data?.kind
  if (kind !== 'image' && kind !== 'video') return false
  return !getPrimaryMediaUrl(node.data)
})

const { panelStyle, schedulePanelUpdate } = useNodePanel(activeEditableNode)
const { uploadStyle, scheduleUploadUpdate } = useMediaUploadButton(
  activeEditableNode,
  showMediaUpload,
)
const { menu: contextMenuState, openMenu, closeMenu } = useCanvasContextMenu()

const contextMenuTitle = computed(() =>
  contextMenuState.value?.connectFrom ? '添加并连接节点' : '添加节点',
)

let lastPaneClickTime = 0

function showUploadNotice(status: UploadNoticeStatus, message: string, autoHideMs = 0) {
  if (uploadNoticeTimer) {
    clearTimeout(uploadNoticeTimer)
    uploadNoticeTimer = null
  }

  uploadNotice.value = { status, message }

  if (autoHideMs > 0) {
    uploadNoticeTimer = setTimeout(() => {
      uploadNotice.value = null
      uploadNoticeTimer = null
    }, autoHideMs)
  }
}

function onPaneContextMenu(payload: { x: number; y: number }) {
  openMenu(payload)
}

function onHandleAddMenu(payload: { x: number; y: number; connectFrom: HandleConnectFrom }) {
  openMenu(payload)
}

function onContextMenuSelect(preset: NodePreset) {
  const state = contextMenuState.value
  if (!state) return
  if (state.connectFrom) {
    canvasRef.value?.addNodeConnected(preset, state.connectFrom)
  } else {
    canvasRef.value?.addNodeAtScreen(preset, state.x, state.y)
  }
  closeMenu()
}

function onToolbarAddNode(preset: NodePreset) {
  if (canvasRef.value) {
    canvasRef.value.addNodeInViewport(preset)
    return
  }
  canvasStore.addNode(preset)
}

function onSchedulePanel() {
  schedulePanelUpdate()
  scheduleUploadUpdate()
}

function onAspectRatioUpdate(value: ImageAspectRatio) {
  canvasStore.updateActiveAspectRatio(value)
}

function onAttachmentRemove(nodeId: string) {
  const targetId = activeEditableNode.value?.id
  if (!targetId) return
  canvasStore.removeUpstreamAttachment(targetId, nodeId)
  onSchedulePanel()
}

function onUndo() {
  closeMenu()
  canvasStore.undo()
  onSchedulePanel()
}

function onRedo() {
  closeMenu()
  canvasStore.redo()
  onSchedulePanel()
}

function onNodeDraggingChange(dragging: boolean) {
  isNodeDragging.value = dragging
  if (!dragging) onSchedulePanel()
}

function onPaneInteraction() {
  closeMenu()
  const now = Date.now()
  if (now - lastPaneClickTime < 350) {
    const defaultPreset = canvasStore.nodePresets[0]
    if (defaultPreset) {
      if (canvasRef.value) {
        canvasRef.value.addNodeInViewport(defaultPreset)
      } else {
        canvasStore.addNode(defaultPreset)
      }
    }
    lastPaneClickTime = 0
    return
  }
  lastPaneClickTime = now
  onSchedulePanel()
}

function beginCanvasContextPick() {
  layoutStore.openChatPanel()
  closeMenu()
  isCanvasContextPicking.value = true
}

function stopCanvasContextPick() {
  isCanvasContextPicking.value = false
}

function resolveContextNodeSrc(node: AiFlowNode) {
  const upload = getPrimaryMediaUpload(node.data)
  const url = getPrimaryMediaUrl(node.data)

  if (upload?.remoteUrl) return upload.remoteUrl
  if (upload?.objectKey?.startsWith('http')) return upload.objectKey
  if (url && !url.startsWith('blob:')) return url
  return undefined
}

function onPickContextNode(node: AiFlowNode) {
  const attachment = getNodeAttachment(node)
  if (!attachment) {
    showUploadNotice('error', '仅支持文本、图片、视频节点', 1800)
    return
  }

  const contextNode: ChatContextNode = {
    id: attachment.id,
    kind: attachment.kind,
    title: attachment.title,
    previewText: attachment.previewText,
    url: attachment.url,
  }

  if (attachment.kind === 'text') {
    contextNode.text = attachment.previewText
  } else {
    const src = resolveContextNodeSrc(node)
    if (!src) {
      showUploadNotice('error', '请等待媒体上传完成后再添加', 2200)
      return
    }
    contextNode.src = src
  }

  const exists = chatContextNodes.value.some(item => item.id === contextNode.id)
  if (exists) {
    showUploadNotice('success', '已在聊天附件栏', 1200)
    return
  }

  chatContextNodes.value = [...chatContextNodes.value, contextNode]
  showUploadNotice('success', '已添加到聊天附件栏', 1200)
}

async function onMediaUpload(payload: File | { nodeId: string; file: File }) {
  const file = payload instanceof File ? payload : payload.file
  const nodeId = payload instanceof File ? activeEditableNode.value?.id : payload.nodeId
  if (!nodeId) return

  const seq = ++uploadNoticeSeq
  showUploadNotice('uploading', '上传中...')

  try {
    const uploadPromise = canvasStore.uploadNodeMedia(nodeId, file)
    onSchedulePanel()
    await uploadPromise
    if (seq === uploadNoticeSeq) {
      showUploadNotice('success', '上传成功', 1600)
    }
  } catch (err) {
    if (seq === uploadNoticeSeq) {
      const message = err instanceof Error ? err.message : '上传失败'
      showUploadNotice('error', message, 2400)
    }
  } finally {
    onSchedulePanel()
  }
}

async function onSplitAndUpload(payload: { nodeId: string; size: MediaSplitGridSize }) {
  const { nodeId, size } = payload

  const seq = ++uploadNoticeSeq
  showUploadNotice('uploading', '正在切分并上传...')

  try {
    const { total, failed } = await canvasStore.splitAndUploadMediaNodes(nodeId, size, (done, total) => {
      if (seq === uploadNoticeSeq) {
        showUploadNotice('uploading', `上传中... ${done}/${total}`)
      }
    })
    
    if (seq === uploadNoticeSeq) {
      if (failed > 0) {
        showUploadNotice('error', `上传完成，但有 ${failed} 个切片失败`, 3000)
      } else {
        showUploadNotice('success', `切分并上传成功 (${total}个)`, 1600)
      }
    }
  } catch (err) {
    if (seq === uploadNoticeSeq) {
      const message = err instanceof Error ? err.message : '切分上传失败'
      showUploadNotice('error', message, 2400)
    }
  } finally {
    onSchedulePanel()
  }
}

async function onClipVideo(payload: { nodeId: string; range: VideoClipRange }) {
  const seq = ++uploadNoticeSeq
  showUploadNotice('uploading', '正在剪辑并上传...')

  try {
    const task = canvasStore.clipAndUploadVideoNode(payload.nodeId, payload.range)
    onSchedulePanel()
    await task

    if (seq === uploadNoticeSeq) {
      showUploadNotice('success', '视频剪辑完成', 1800)
    }
  } catch (err) {
    if (seq === uploadNoticeSeq) {
      const message = err instanceof Error ? err.message : '视频剪辑失败'
      showUploadNotice('error', message, 2600)
    }
  } finally {
    onSchedulePanel()
  }
}

function handlePointerMove(event: PointerEvent) {
  if (!isResizing.value) return
  const nextWidth = window.innerWidth - event.clientX
  layoutStore.setChatPanelWidth(nextWidth)
}

function stopResize() {
  isResizing.value = false
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  window.removeEventListener('pointermove', handlePointerMove)
  window.removeEventListener('pointerup', stopResize)
}

function startResize(event: PointerEvent) {
  event.preventDefault()
  isResizing.value = true
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
  window.addEventListener('pointermove', handlePointerMove)
  window.addEventListener('pointerup', stopResize)
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName.toLowerCase()
  return tag === 'input' || tag === 'textarea' || target.isContentEditable
}

function onDocumentKeydown(event: KeyboardEvent) {
  if (isEditableTarget(event.target)) return

  const key = event.key.toLowerCase()
  const commandKey = event.metaKey || event.ctrlKey

  if (event.key === 'Escape' && isCanvasContextPicking.value) {
    event.preventDefault()
    event.stopImmediatePropagation()
    stopCanvasContextPick()
    return
  }

  if (commandKey && key === 'z') {
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.shiftKey) onRedo()
    else onUndo()
    return
  }

  if (commandKey && key === 'y') {
    event.preventDefault()
    event.stopImmediatePropagation()
    onRedo()
    return
  }

  if (commandKey && key === 'c') {
    if (canvasStore.selectedNodeIds.size === 0 && !canvasStore.selectedNodeId) return
    event.preventDefault()
    event.stopImmediatePropagation()
    canvasStore.copySelectedNodes()
    return
  }

  if (commandKey && key === 'v') {
    event.preventDefault()
    event.stopImmediatePropagation()
    const pastedNodes = canvasStore.pasteCopiedNodes()
    if (pastedNodes.length > 0) {
      closeMenu()
      onSchedulePanel()
    }
    return
  }

  if (event.key === 'Delete' || event.key === 'Backspace') {
    if (canvasStore.selectedNodeIds.size === 0 && !canvasStore.selectedNodeId) return
    event.preventDefault()
    event.stopImmediatePropagation()
    closeMenu()
    canvasStore.deleteSelectedNodes()
    onSchedulePanel()
  }
}

onBeforeUnmount(() => {
  stopResize()
  if (uploadNoticeTimer) clearTimeout(uploadNoticeTimer)
  document.removeEventListener('keydown', onDocumentKeydown, true)
})

onMounted(async () => {
  document.addEventListener('keydown', onDocumentKeydown, true)
  const projectId = (route.params.projectId as string | undefined) ?? 'default'
  await canvasStore.loadProject(projectId)
  onSchedulePanel()
})
</script>

<template>
  <div class="dark relative h-dvh overflow-hidden bg-background text-foreground">
    <main class="h-full min-h-0">
      <section
        class="relative h-full w-full overflow-hidden transition-[margin] duration-300 ease-out"
        :style="canvasStyle"
      >
        <div
          v-if="canvasStore.loading"
          class="absolute inset-0 z-50 flex items-center justify-center bg-canvas-bg/80 text-text-muted"
        >
          加载画布中…
        </div>

        <CanvasToolbar
          :project-name="canvasStore.projectName"
          :saving="canvasStore.saving"
          :can-undo="canvasStore.canUndo"
          :can-redo="canvasStore.canRedo"
          :presets="canvasStore.nodePresets"
          @add-node="onToolbarAddNode"
          @undo="onUndo"
          @redo="onRedo"
          @save="canvasStore.saveCurrentProject"
        />

        <InfiniteCanvas
          ref="canvasRef"
          v-model:nodes="canvasStore.nodes"
          v-model:edges="canvasStore.edges"
          :context-picking="isCanvasContextPicking"
          @connect="canvasStore.connect"
          @pane-interaction="onPaneInteraction"
          @pane-context-menu="onPaneContextMenu"
          @handle-add-menu="onHandleAddMenu"
          @schedule-panel="onSchedulePanel"
          @node-dragging-change="onNodeDraggingChange"
          @media-upload="onMediaUpload"
          @split-and-upload="onSplitAndUpload"
          @clip-video="onClipVideo"
          @pick-context-node="onPickContextNode"
        />

        <div
          v-if="isCanvasContextPicking"
          class="absolute left-1/2 top-3 z-[90] flex w-[min(300px,calc(100vw-24px))] -translate-x-1/2 items-center justify-between rounded-xl bg-emerald-400 px-3 py-2 text-black shadow-[0_12px_28px_rgba(52,211,153,0.2)] ring-1 ring-white/20"
          role="status"
          aria-live="polite"
        >
          <div class="min-w-0">
            <div class="truncate text-sm font-bold leading-none">从画布添加</div>
            <div class="mt-0.5 truncate text-xs font-medium text-black/62">点击节点添加为引用</div>
          </div>
          <button
            type="button"
            class="ml-3 h-7 shrink-0 rounded-full bg-black/16 px-3 text-xs font-semibold text-black transition hover:bg-black/24 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/45"
            @click="stopCanvasContextPick"
          >
            退出
          </button>
        </div>

        <div
          v-if="uploadNotice"
          class="pointer-events-none absolute bottom-8 left-1/2 z-[80] flex h-14 w-[min(360px,calc(100vw-32px))] -translate-x-1/2 items-center gap-3 rounded-lg bg-[#2c2c2f] px-5 text-white shadow-[0_14px_36px_rgba(0,0,0,0.42)] ring-1 ring-white/10"
          role="status"
          aria-live="polite"
        >
          <div
            v-if="uploadNotice.status === 'uploading'"
            class="size-5 animate-spin rounded-full border-2 border-white/10 border-t-white/35"
            aria-hidden="true"
          />
          <div
            v-else-if="uploadNotice.status === 'success'"
            class="flex size-5 items-center justify-center rounded-full bg-emerald-400 text-black"
            aria-hidden="true"
          >
            <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.25">
              <path d="M3.5 8.5 6.5 11 12.5 4.5" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </div>
          <div
            v-else
            class="flex size-5 items-center justify-center rounded-full bg-red-400 text-white"
            aria-hidden="true"
          >
            <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.25">
              <path d="M5 5l6 6M11 5l-6 6" stroke-linecap="round" />
            </svg>
          </div>
          <span class="text-base font-semibold leading-none tracking-wide">
            {{ uploadNotice.message }}
          </span>
        </div>
      </section>
    </main>

    <button
      v-if="!layoutStore.chatPanelOpen"
      type="button"
      class="absolute right-6 top-1/2 z-50 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-zinc-700/80 bg-zinc-800/95 text-zinc-200 shadow-2xl backdrop-blur transition hover:bg-zinc-700"
      aria-label="打开聊天"
      @click="layoutStore.openChatPanel"
    >
      <MessageCircle class="size-5" />
    </button>

    <aside
      v-if="layoutStore.chatPanelOpen"
      class="absolute inset-y-0 right-0 z-40 flex min-h-0 border-l border-white/10 bg-background shadow-[-22px_0_55px_rgba(0,0,0,0.28)] transition-transform duration-300 ease-out"
      :style="chatPanelStyle"
    >
      <div
        class="absolute inset-y-0 left-0 z-50 w-2 -translate-x-1 cursor-col-resize"
        role="separator"
        aria-orientation="vertical"
        :aria-valuemin="layoutStore.minChatWidth"
        :aria-valuemax="layoutStore.maxChatWidth"
        :aria-valuenow="layoutStore.clampedChatPanelWidth"
        @pointerdown="startResize"
      >
        <div
          class="mx-auto h-full w-px bg-white/10 transition"
          :class="isResizing ? 'bg-emerald-300/70' : 'hover:bg-white/30'"
        />
      </div>

      <ChatView
        v-model:context-nodes="chatContextNodes"
        class="min-w-0 flex-1"
        @begin-canvas-context-pick="beginCanvasContextPick"
        @close="layoutStore.closeChatPanel"
      />
    </aside>

    <Teleport to="body">
      <CanvasContextMenu
        v-if="contextMenuState"
        :x="contextMenuState.x"
        :y="contextMenuState.y"
        :presets="canvasStore.nodePresets"
        :title="contextMenuTitle"
        @select="onContextMenuSelect"
      />
      <MediaUploadButton
        v-if="showMediaUpload && activeEditableNode"
        :kind="activeKind"
        :style="uploadStyle"
        @upload="onMediaUpload"
      />
      <NodeInputPanel
        v-if="showInputPanel && activeEditableNode"
        :key="activeEditableNode.id"
        floating
        :panel-style="panelStyle"
        :prompt="activePrompt"
        :kind="activeKind"
        :aspect-ratio="activeAspectRatio"
        :error-message="activeErrorMessage"
        :model-label="canvasStore.panelConfig.modelLabel"
        :ref-label="canvasStore.panelConfig.refLabel"
        :spec-label="canvasStore.panelConfig.specLabel"
        :credits="canvasStore.panelConfig.credits"
        :upstream-attachments="upstreamAttachments"
        :loading="canvasStore.isNodeGenerating(activeEditableNode.id)"
        @update:prompt="canvasStore.updateActivePrompt"
        @update:aspect-ratio="onAspectRatioUpdate"
        @remove-attachment="onAttachmentRemove"
        @submit="canvasStore.submitActiveNode"
      />
    </Teleport>
  </div>
</template>
