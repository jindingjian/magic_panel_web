<template>
  <div class="ai-node nowheel flex flex-col overflow-visible">
    <CanvasMediaNodeToolbar
      v-if="showMediaToolbar"
      :node-id="id"
      :kind="kind"
      :clip-enabled="canClipVideo"
      :clip-active="isClipMode"
      :clip-disabled-reason="clipDisabledReason"
      @split="splitMedia"
      @clip="toggleClipMode"
    />
    <div
      class="ai-node__header mb-2 flex shrink-0 items-center gap-[2px] text-xs text-zinc-500"
      :style="headerStyle"
    >
      <svg
        v-if="kind === 'text'"
        class="h-3.5 w-3.5 shrink-0"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.25"
      >
        <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h7" stroke-linecap="round" />
      </svg>
      <svg
        v-else-if="kind === 'playlist'"
        class="h-3.5 w-3.5 shrink-0"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.25"
      >
        <path d="M3 4h7M3 8h7M3 12h5" stroke-linecap="round" />
        <path d="M12 4v5.5a1.5 1.5 0 1 0 1 1.4V5.5h1.5" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <svg
        v-else-if="kind === 'image'"
        class="h-3.5 w-3.5 shrink-0"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.25"
      >
        <rect x="2" y="2" width="12" height="12" rx="1.5" />
        <circle cx="5.5" cy="5.5" r="1" fill="currentColor" stroke="none" />
        <path d="M14 11l-3.5-3.5L4 14" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <svg
        v-else-if="kind === 'video'"
        class="h-3.5 w-3.5 shrink-0"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.25"
      >
        <rect x="2" y="3" width="12" height="10" rx="1.5" />
        <path d="M7 6.5v3l3-1.5-3-1.5z" fill="currentColor" stroke="none" />
      </svg>
      <span class="truncate font-medium tracking-wide text-xs">{{ headerLabel }}</span>
    </div>

    <div class="ai-node__shell relative overflow-visible">
      <div
        ref="bodyRef"
        class="ai-node__body relative box-border shrink-0 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/90 transition-[border-color,box-shadow] duration-200"
        :class="[bodyClass, { 'p-0': hasMedia }]"
        :style="bodyStyle"
      >
        <div
          v-if="data.status === 'loading' && !isTextLike"
          class="absolute right-2.5 top-2.5 z-10 h-4 w-4 animate-spin rounded-full border-2 border-zinc-500 border-t-zinc-300"
        />
        <div v-else-if="data.status === 'success'" class="absolute right-2.5 top-2.5 z-10 text-[10px] text-emerald-500">
          ✓
        </div>
        <div v-else-if="data.status === 'error'" class="absolute right-2.5 top-2.5 z-10 text-[10px] text-red-400">
          !
        </div>

        <div
          v-if="isTextLike"
          class="flex h-full flex-col overflow-hidden"
          :class="{ 'pointer-events-none': isNodeLoading }"
          @dblclick.stop="startEdit"
        >
          <textarea
            v-if="isEditing"
            ref="textareaRef"
            v-model="draft"
            class="ui-scrollbar nodrag nopan nowheel h-full min-h-0 w-full resize-none border-0 bg-transparent p-2 text-[13px] leading-relaxed text-zinc-300 outline-none placeholder:text-zinc-600"
            :placeholder="styleConfig.placeholder"
            :disabled="isNodeLoading"
            @blur="commitEdit"
            @keydown="onEditKeydown"
            @mousedown.stop
            @click.stop
          />
          <div
            v-else-if="showTextLoadingSkeleton"
            class="flex h-full flex-col gap-2 px-3 py-3"
            aria-hidden="true"
          >
            <div class="ai-node__skeleton-bar h-2.5 w-[96%] rounded-full" />
            <div class="ai-node__skeleton-bar h-2.5 w-[68%] rounded-full" />
            <div class="ai-node__skeleton-bar h-2.5 w-[34%] rounded-full" />
          </div>
          <p
            v-else
            class="ui-scrollbar nowheel min-h-0 flex-1 cursor-text select-none overflow-y-auto p-2 text-[13px] leading-relaxed break-words whitespace-pre-wrap"
            :class="hasContent ? 'text-zinc-300' : 'text-zinc-600'"
          >
            {{ viewText }}
          </p>
          <p
            v-if="nodeErrorMessage"
            class="border-t border-red-500/20 bg-red-500/10 px-3 py-2 text-[11px] leading-4 text-red-200"
          >
            {{ nodeErrorMessage }}
          </p>
        </div>

        <div v-else-if="kind === 'image'" class="h-full w-full">
          <div v-if="hasMedia" class="relative h-full w-full overflow-hidden">
            <img
              :src="primaryMediaUrl"
              alt=""
              :class="mediaElementClass"
              :style="mediaElementStyle"
            />
            <MediaUploadButton
              v-if="showMediaReplaceButton"
              class="absolute right-2 top-2 z-20"
              :kind="kind"
              variant="overlay"
              label="替换"
              @upload="onReplaceMedia"
            />
          </div>
          <div v-else class="flex h-full items-center justify-center p-4">
            <svg
              class="h-12 w-12 text-zinc-600"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.25"
            >
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor" stroke="none" />
              <path d="M21 15l-5-5L5 21" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </div>
        </div>

        <div
          v-else-if="kind === 'video'"
          ref="videoContainerRef"
          class="ai-node__video nopan nowheel relative h-full w-full"
          @mouseenter="onVideoEnter"
          @mouseleave="onVideoLeave"
        >
          <video
            v-if="hasMedia"
            ref="videoRef"
            :src="primaryMediaUrl"
            :class="['nopan nowheel', mediaElementClass]"
            :style="mediaElementStyle"
            muted
            playsinline
            loop
            preload="metadata"
            @click.prevent
            @loadedmetadata="onVideoMetadataChange"
            @durationchange="onVideoMetadataChange"
          />
          <MediaUploadButton
            v-if="showMediaReplaceButton"
            class="absolute right-2 top-2 z-20"
            :kind="kind"
            variant="overlay"
            label="替换"
            @upload="onReplaceMedia"
          />
          <VideoNodeControls
            v-if="hasMedia && isVideoHovering && !isClipMode"
            :video="videoRef"
            :container="videoContainerRef"
          />
          <div v-else class="flex h-full items-center justify-center p-4">
            <div class="flex h-14 w-14 items-center justify-center rounded-xl border border-zinc-700/80 bg-zinc-800/60">
              <svg class="ml-0.5 h-6 w-6 text-zinc-500" viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5v14l11-7z" />
              </svg>
            </div>
          </div>
        </div>

        <div
          v-if="isMediaNode && nodeErrorMessage"
          class="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-red-950/95 via-red-950/80 to-transparent px-3 py-2 pt-6 text-[11px] leading-4 text-red-100"
        >
          {{ nodeErrorMessage }}
        </div>
      </div>

      <Handle type="target" :position="Position.Left" class="ai-node__handle" @mousedown.stop @click.stop />
      <Handle type="source" :position="Position.Right" class="ai-node__handle" @mousedown.stop @click.stop />
    </div>

    <VideoClipEditorOverlay
      v-if="kind === 'video' && hasMedia && isClipMode"
      :title="props.data.title || '视频剪辑'"
      :video-src="primaryMediaUrl || ''"
      :source-rect="clipSourceRect"
      :initial-preview-time-ms="clipPreviewTimeMs"
      :min-duration-ms="VIDEO_CLIP_MIN_DURATION_MS"
      @cancel="cancelClipMode"
      @confirm="confirmClipFromOverlay"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { CSSProperties } from 'vue'
import { Handle, Position } from '@vue-flow/core'
import { DEFAULT_NODE_BODY_SIZE, NODE_STYLE } from '@/constants/nodeStyles'
import { useCanvasStore } from '@/stores/canvas'
import CanvasMediaNodeToolbar from '@/components/canvas/CanvasMediaNodeToolbar.vue'
import MediaUploadButton from '@/components/canvas/MediaUploadButton.vue'
import VideoClipEditorOverlay from '@/components/canvas/VideoClipEditorOverlay.vue'
import VideoNodeControls from '@/components/canvas/VideoNodeControls.vue'
import { getPrimaryMediaStorageUrl, getPrimaryMediaUrl } from '@/utils/nodeMedia'
import { getNodeContent } from '@/utils/nodeText'
import { VIDEO_CLIP_MIN_DURATION_MS, getVideoClipUnsupportedReason, isVideoClipSupported } from '@/utils/videoClip'
import type { AiNodeData, MediaSplitGridSize, NodeKind, VideoClipRange } from '@/types/canvas'

const props = withDefaults(
  defineProps<{
    id: string
    data: AiNodeData
    selected?: boolean
  }>(),
  {
    selected: false,
  },
)

const emit = defineEmits<{
  'media-upload': [payload: { nodeId: string; file: File }]
  'split-and-upload': [payload: { nodeId: string; size: MediaSplitGridSize }]
  'clip-video': [payload: { nodeId: string; range: VideoClipRange }]
}>()

const canvasStore = useCanvasStore()

const isEditing = ref(false)
const draft = ref('')
const pendingDisplay = ref<string | null>(null)
const textareaRef = ref<HTMLTextAreaElement | null>(null)
const bodyRef = ref<HTMLElement | null>(null)
const videoRef = ref<HTMLVideoElement | null>(null)
const videoContainerRef = ref<HTMLElement | null>(null)
const isVideoHovering = ref(false)
const isClipMode = ref(false)
const clipSourceRect = ref<{ left: number; top: number; width: number; height: number } | null>(null)
const clipPreviewTimeMs = ref(0)
const videoDurationSeconds = ref(0)

const kind = computed<NodeKind>(() => props.data.kind ?? 'text')
const styleConfig = computed(() => NODE_STYLE[kind.value])
const isTextLike = computed(() => kind.value === 'text' || kind.value === 'playlist')
const isMediaNode = computed(() => kind.value === 'image' || kind.value === 'video')
const isNodeLoading = computed(() => props.data.status === 'loading')
const showTextLoadingSkeleton = computed(() => isTextLike.value && isNodeLoading.value && !isEditing.value)

const primaryMediaUrl = computed(() => getPrimaryMediaUrl(props.data))
const primaryMediaStorageUrl = computed(() => getPrimaryMediaStorageUrl(props.data))
const hasMedia = computed(() => Boolean(primaryMediaUrl.value))
const isLocalMediaUrl = computed(() => primaryMediaUrl.value?.startsWith('blob:') ?? false)
const mediaCrop = computed(() => props.data.mediaCrop)
const canClipVideo = computed(() => kind.value === 'video' && hasMedia.value && isVideoClipSupported())
const clipDisabledReason = computed(() => {
  if (kind.value !== 'video') return ''
  return getVideoClipUnsupportedReason() || '当前视频暂不可剪辑'
})
const showMediaToolbar = computed(() => (
  isMediaNode.value &&
  hasMedia.value &&
  props.selected &&
  !canvasStore.hasMultiSelection &&
  (!isLocalMediaUrl.value || Boolean(primaryMediaStorageUrl.value))
))
const showMediaReplaceButton = computed(() => showMediaToolbar.value && props.selected)

const bodySize = computed(
  () => props.data.mediaSize ?? DEFAULT_NODE_BODY_SIZE[kind.value],
)

const headerStyle = computed<CSSProperties>(() => ({
  width: `${bodySize.value.width}px`,
}))

const headerLabel = computed(() => {
  if (props.data.mediaCrop) return props.data.title || styleConfig.value.label
  return styleConfig.value.label
})

const bodyStyle = computed(() => ({
  width: `${bodySize.value.width}px`,
  height: `${bodySize.value.height}px`,
}))

const bodyClass = computed(() => {
  if (isTextLike.value) return styleConfig.value.bodyClass
  return ''
})

const resolvedText = computed(() => {
  if (isEditing.value) return draft.value
  if (pendingDisplay.value !== null) return pendingDisplay.value
  return getNodeContent(props.data)
})

const hasContent = computed(() => resolvedText.value.trim().length > 0)

const viewText = computed(() => {
  const text = resolvedText.value.trim()
  if (!text) return styleConfig.value.placeholder
  return text
})
const nodeErrorMessage = computed(() => props.data.errorMessage?.trim() ?? '')

const mediaElementClass = computed(() => {
  if (!mediaCrop.value) return 'block h-full w-full object-cover'
  return 'block max-w-none object-fill'
})

const mediaElementStyle = computed<CSSProperties>(() => {
  const crop = mediaCrop.value
  if (!crop) return {}

  return {
    width: `${crop.cols * 100}%`,
    height: `${crop.rows * 100}%`,
    maxWidth: 'none',
    transform: `translate3d(-${(crop.col * 100) / crop.cols}%, -${(crop.row * 100) / crop.rows}%, 0)`,
    transformOrigin: 'left top',
  }
})

function splitMedia(size: MediaSplitGridSize) {
  emit('split-and-upload', { nodeId: props.id, size })
}

function onReplaceMedia(file: File) {
  emit('media-upload', { nodeId: props.id, file })
}

function onVideoMetadataChange() {
  videoDurationSeconds.value = videoRef.value?.duration || 0
}

function toggleClipMode() {
  if (!canClipVideo.value) return

  if (isClipMode.value) {
    cancelClipMode()
    return
  }

  const sourceRect = bodyRef.value?.getBoundingClientRect()
  clipSourceRect.value = sourceRect
    ? {
        left: sourceRect.left,
        top: sourceRect.top,
        width: sourceRect.width,
        height: sourceRect.height,
      }
    : null

  isClipMode.value = true
  isVideoHovering.value = true
  const video = videoRef.value
  clipPreviewTimeMs.value = Math.max(0, Math.round((video?.currentTime || 0) * 1000))
  if (!video) return
  video.pause()
}

function cancelClipMode() {
  isClipMode.value = false
  clipSourceRect.value = null
}

function confirmClipFromOverlay(range: VideoClipRange) {
  emit('clip-video', {
    nodeId: props.id,
    range: { ...range },
  })
  cancelClipMode()
}

function onVideoEnter() {
  isVideoHovering.value = true
  if (!hasMedia.value) return
  void videoRef.value?.play()
}

function onVideoLeave() {
  if (isClipMode.value) return
  isVideoHovering.value = false
  const video = videoRef.value
  if (!video) return
  video.pause()
}

function pauseVideo() {
  isVideoHovering.value = false
  const video = videoRef.value
  if (!video) return
  video.pause()
}

function startEdit() {
  if (!isTextLike.value || isEditing.value || isNodeLoading.value) return
  draft.value = pendingDisplay.value ?? getNodeContent(props.data)
  pendingDisplay.value = null
  isEditing.value = true
  nextTick(() => {
    const el = textareaRef.value
    if (!el) return
    el.focus()
    el.select()
  })
}

function commitEdit() {
  if (!isEditing.value) return
  const value = draft.value
  pendingDisplay.value = value
  canvasStore.patchNodeData(props.id, { content: value })
  isEditing.value = false
}

function cancelEdit() {
  isEditing.value = false
  pendingDisplay.value = null
}

function onEditKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    cancelEdit()
    return
  }
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    commitEdit()
  }
}

watch(
  () => primaryMediaUrl.value,
  () => {
    pauseVideo()
    cancelClipMode()
    videoDurationSeconds.value = 0
  }
)

watch(
  () => props.data.content,
  content => {
    if (isEditing.value) return
    if (pendingDisplay.value !== null && content === pendingDisplay.value) {
      pendingDisplay.value = null
    }
    if (pendingDisplay.value === null) {
      draft.value = getNodeContent(props.data)
    }
  }
)

watch(
  () => props.selected,
  selected => {
    if (!selected) {
      cancelClipMode()
      isVideoHovering.value = false
    }
  },
)
</script>

<style scoped>
.ai-node__skeleton-bar {
  background: linear-gradient(
    90deg,
    rgb(212 212 216 / 0.55) 0%,
    rgb(244 244 245 / 0.9) 45%,
    rgb(212 212 216 / 0.55) 90%
  );
  background-size: 220% 100%;
  animation: ai-node-skeleton-shimmer 1.2s ease-in-out infinite;
}

.ai-node__skeleton-bar:nth-child(2) {
  animation-delay: 0.12s;
}

.ai-node__skeleton-bar:nth-child(3) {
  animation-delay: 0.24s;
}

@keyframes ai-node-skeleton-shimmer {
  0% {
    background-position: 120% 0;
    opacity: 0.55;
  }

  45% {
    opacity: 0.95;
  }

  100% {
    background-position: -80% 0;
    opacity: 0.55;
  }
}
</style>
