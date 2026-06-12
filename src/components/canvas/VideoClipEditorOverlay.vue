<template>
  <Teleport to="body">
    <div
      class="fixed inset-0 z-[120] flex items-center justify-center"
      @mousedown.stop
      @click.stop
    >
      <div
        class="absolute inset-0 bg-black/72 transition-opacity duration-250"
        :class="isEntered ? 'opacity-100' : 'opacity-0'"
        @click="emit('cancel')"
      />

      <div
        class="relative rounded-[32px] border border-white/10 bg-[#111112]/96 p-5 shadow-[0_40px_120px_rgba(0,0,0,0.5)] backdrop-blur-xl transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
        :style="panelStyle"
      >
        <div class="mb-3 flex items-center gap-2 text-white/70">
          <div class="flex h-7 items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 text-xs font-medium tracking-wide">
            <span class="inline-block h-2 w-2 rounded-full bg-white/70" />
            <span>Video</span>
          </div>
          <div class="min-w-0 truncate text-sm text-white/55">
            {{ title || '视频剪辑' }}
          </div>
        </div>

        <div class="flex justify-center">
          <div
            class="relative overflow-hidden rounded-[24px] border border-white/8 bg-black"
            :style="videoFrameStyle"
          >
            <video
              ref="previewVideoRef"
              :src="videoSrc"
              class="block h-full w-full object-cover"
              muted
              playsinline
              preload="metadata"
              @loadedmetadata="onVideoLoadedMetadata"
            />

            <div class="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent px-4 pb-3 pt-10">
              <div class="flex items-end justify-between gap-3">
                <div class="rounded-full bg-black/50 px-3 py-1 text-xs font-medium text-white/85">
                  {{ formatTime(previewTimeMs / 1000) }}
                </div>
                <div class="rounded-full bg-black/50 px-3 py-1 text-xs font-medium text-white/70">
                  已选择 {{ formatDurationText }}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="mt-5 flex items-center gap-3">
          <button
            type="button"
            class="shrink-0 flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-white/75 transition hover:bg-white/[0.08] hover:text-white"
            title="取消"
            @click="emit('cancel')"
          >
            <X class="h-5 w-5" :stroke-width="1.9" />
          </button>

          <div class="min-w-0 flex-1">
            <div
              ref="timelineTrackRef"
              class="relative h-[62px] overflow-hidden rounded-[20px] border border-white/8 bg-white/[0.06]"
              @pointerdown="onTrackPointerDown"
            >
              <div class="absolute inset-0 flex">
                <template v-if="thumbnailFrames.length > 0">
                  <div
                    v-for="(frame, index) in thumbnailFrames"
                    :key="`${frame}-${index}`"
                    class="h-full flex-1 overflow-hidden"
                  >
                    <img
                      :src="frame"
                      alt=""
                      class="block h-full w-full object-cover opacity-95"
                      draggable="false"
                    />
                  </div>
                </template>
                <template v-else>
                  <div
                    v-for="index in thumbnailCount"
                    :key="index"
                    class="h-full flex-1 bg-[linear-gradient(135deg,rgba(63,63,70,0.9),rgba(39,39,42,0.82)_52%,rgba(24,24,27,0.9))]"
                  />
                </template>
              </div>

              <div class="pointer-events-none absolute inset-y-0 left-0 bg-black/45" :style="inactiveLeftStyle" />
              <div class="pointer-events-none absolute inset-y-0 right-0 bg-black/45" :style="inactiveRightStyle" />

              <div
                class="pointer-events-none absolute inset-y-0 overflow-hidden rounded-[18px] border border-white/45 bg-white/10 shadow-[0_0_0_1px_rgba(255,255,255,0.08),0_10px_30px_rgba(0,0,0,0.18)]"
                :style="selectionStyle"
              >
                <div class="absolute inset-x-3 top-1/2 -translate-y-1/2 truncate text-center text-xs font-semibold text-white drop-shadow">
                  {{ formatDurationText }}
                </div>
              </div>

              <button
                type="button"
                data-ignore-track-click
                class="absolute inset-y-0 z-10 cursor-ew-resize bg-white/0 hover:bg-white/5"
                :style="leftHandleStyle"
                title="调整开始时间"
                @pointerdown.stop.prevent="startSelectionDrag('resize-left', $event)"
              >
                <span class="absolute inset-y-[8px] left-1/2 flex w-[18px] -translate-x-1/2 items-center justify-center rounded-full border border-white/20 bg-black/35 backdrop-blur-sm">
                  <span class="h-5 w-[2px] rounded-full bg-white/90" />
                </span>
              </button>

              <button
                type="button"
                data-ignore-track-click
                class="absolute inset-y-0 z-10 cursor-ew-resize bg-white/0 hover:bg-white/5"
                :style="rightHandleStyle"
                title="调整结束时间"
                @pointerdown.stop.prevent="startSelectionDrag('resize-right', $event)"
              >
                <span class="absolute inset-y-[8px] left-1/2 flex w-[18px] -translate-x-1/2 items-center justify-center rounded-full border border-white/20 bg-black/35 backdrop-blur-sm">
                  <span class="h-5 w-[2px] rounded-full bg-white/90" />
                </span>
              </button>

              <button
                type="button"
                data-ignore-track-click
                class="absolute inset-y-0 z-[9] cursor-grab active:cursor-grabbing bg-transparent"
                :style="selectionStyle"
                title="移动选中区间"
                @pointerdown.stop.prevent="startSelectionInteraction('move', $event)"
              />

              <div
                class="pointer-events-none absolute inset-y-[4px] z-[11] w-px bg-white shadow-[0_0_0_1px_rgba(255,255,255,0.28)]"
                :style="previewLineStyle"
              />
            </div>

            <div class="mt-3 flex items-center justify-between gap-4 text-xs text-white/55">
              <span>{{ formatTime(0) }}</span>
              <div class="flex items-center gap-3 text-[11px] text-white/65">
                <span>开始 {{ formatTime(clipRange.startMs / 1000) }}</span>
                <span>结束 {{ formatTime(clipRange.endMs / 1000) }}</span>
              </div>
              <span>{{ formatTime(durationMs / 1000) }}</span>
            </div>
          </div>

          <button
            type="button"
            class="shrink-0 flex h-11 w-11 items-center justify-center rounded-full bg-white text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:bg-white/15 disabled:text-white/35"
            title="确认剪辑"
            :disabled="!canConfirm"
            @click="emit('confirm', clipRange)"
          >
            <Check class="h-5 w-5" :stroke-width="2.1" />
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, X } from 'lucide-vue-next'
import type { VideoClipRange } from '@/types/canvas'

type RectLike = {
  left: number
  top: number
  width: number
  height: number
}

type DragMode = 'move' | 'resize-left' | 'resize-right'

type DragState = {
  didMove: boolean
  mode: DragMode
  startClientX: number
  range: VideoClipRange
  previewTimeMs: number
}

const props = withDefaults(defineProps<{
  title: string
  videoSrc: string
  sourceRect?: RectLike | null
  initialPreviewTimeMs?: number
  minDurationMs?: number
}>(), {
  sourceRect: null,
  initialPreviewTimeMs: 0,
  minDurationMs: 1000,
})

const emit = defineEmits<{
  cancel: []
  confirm: [range: VideoClipRange]
}>()

const previewVideoRef = ref<HTMLVideoElement | null>(null)
const timelineTrackRef = ref<HTMLElement | null>(null)
const isEntered = ref(false)
const durationMs = ref(0)
const clipRange = ref<VideoClipRange>({
  startMs: 0,
  endMs: props.minDurationMs,
})
const previewTimeMs = ref(0)
const videoAspectRatio = ref(16 / 9)
const viewport = ref({
  width: window.innerWidth,
  height: window.innerHeight,
})
const thumbnailFrames = ref<string[]>([])
const thumbnailCount: number = 10

let resizeObserver: ResizeObserver | null = null
let dragState: DragState | null = null
let thumbnailJobId = 0

const formatDurationText = computed(() => `${((clipRange.value.endMs - clipRange.value.startMs) / 1000).toFixed(2)}s`)
const selectionStartPercent = computed(() => {
  const duration = durationMs.value || 1
  return (clipRange.value.startMs / duration) * 100
})
const selectionEndPercent = computed(() => {
  const duration = durationMs.value || 1
  return (clipRange.value.endMs / duration) * 100
})

const targetVideoSize = computed(() => {
  const maxWidth = Math.max(420, viewport.value.width - 120)
  const desiredWidth = Math.min(Math.max(720, props.sourceRect?.width ?? 0), maxWidth, 960)
  const ratio = videoAspectRatio.value || 16 / 9
  let width = desiredWidth
  let height = width / ratio
  const maxHeight = Math.max(240, viewport.value.height - 260)

  if (height > maxHeight) {
    height = maxHeight
    width = height * ratio
  }

  return {
    width: Math.round(width),
    height: Math.round(height),
  }
})

const panelSize = computed(() => {
  const maxPanelWidth = Math.max(360, viewport.value.width - 40)
  const comfortablePanelWidth = Math.min(620, maxPanelWidth)
  const width = clamp(
    Math.max(targetVideoSize.value.width + 40, comfortablePanelWidth),
    320,
    maxPanelWidth,
  )

  return {
    width: Math.round(width),
    height: targetVideoSize.value.height + 170,
  }
})

const shouldZoomFromNode = computed(() => {
  const source = props.sourceRect
  if (!source) return false
  return source.width < panelSize.value.width * 0.9 || source.height < panelSize.value.height * 0.9
})

const initialTransform = computed(() => {
  const source = props.sourceRect
  if (!source || !shouldZoomFromNode.value) return 'translate3d(0, 20px, 0) scale(0.96)'

  const viewportCenterX = viewport.value.width / 2
  const viewportCenterY = viewport.value.height / 2
  const sourceCenterX = source.left + source.width / 2
  const sourceCenterY = source.top + source.height / 2
  const scale = Math.min(
    1,
    source.width / panelSize.value.width,
    source.height / panelSize.value.height,
  )

  return `translate3d(${Math.round(sourceCenterX - viewportCenterX)}px, ${Math.round(sourceCenterY - viewportCenterY)}px, 0) scale(${Math.max(scale, 0.42)})`
})

const panelStyle = computed(() => ({
  width: `${panelSize.value.width}px`,
  minHeight: `${panelSize.value.height}px`,
  opacity: isEntered.value ? '1' : '0.72',
  transform: isEntered.value ? 'translate3d(0, 0, 0) scale(1)' : initialTransform.value,
}))

const videoFrameStyle = computed(() => ({
  width: `${targetVideoSize.value.width}px`,
  height: `${targetVideoSize.value.height}px`,
}))

const selectionStyle = computed(() => {
  return {
    left: `${selectionStartPercent.value}%`,
    width: `${selectionEndPercent.value - selectionStartPercent.value}%`,
  }
})

const leftHandleStyle = computed(() => ({
  left: `calc(${selectionStyle.value.left} - 12px)`,
  width: '24px',
}))

const rightHandleStyle = computed(() => {
  return {
    left: `calc(${selectionEndPercent.value}% - 12px)`,
    width: '24px',
  }
})

const inactiveLeftStyle = computed(() => ({
  width: `${selectionStartPercent.value}%`,
}))

const inactiveRightStyle = computed(() => ({
  width: `${100 - selectionEndPercent.value}%`,
}))

const previewLineStyle = computed(() => {
  const duration = durationMs.value || 1
  return {
    left: `${(previewTimeMs.value / duration) * 100}%`,
  }
})

const canConfirm = computed(() => durationMs.value > 0 && clipRange.value.endMs - clipRange.value.startMs >= props.minDurationMs)

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00.0'
  const minutes = Math.floor(seconds / 60)
  const remain = seconds - minutes * 60
  const wholeSeconds = Math.floor(remain)
  const decimal = Math.floor((remain - wholeSeconds) * 10)
  return `${minutes}:${String(wholeSeconds).padStart(2, '0')}.${decimal}`
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function getTrackRect() {
  return timelineTrackRef.value?.getBoundingClientRect() ?? null
}

function getTimeFromClientX(clientX: number) {
  const rect = getTrackRect()
  if (!rect || rect.width <= 0 || durationMs.value <= 0) return 0
  const ratio = clamp((clientX - rect.left) / rect.width, 0, 1)
  return ratio * durationMs.value
}

function updatePreviewFrame(timeMs: number) {
  previewTimeMs.value = clamp(timeMs, 0, durationMs.value || 0)
  const video = previewVideoRef.value
  if (!video) return
  video.pause()
  const nextTime = previewTimeMs.value / 1000
  if (Math.abs(video.currentTime - nextTime) > 0.01) {
    video.currentTime = nextTime
  }
}

function applyClipRange(nextRange: VideoClipRange, nextPreviewTimeMs?: number) {
  if (durationMs.value <= 0) return
  const minDuration = props.minDurationMs
  const maxStart = Math.max(0, durationMs.value - minDuration)
  const startMs = clamp(nextRange.startMs, 0, maxStart)
  const endMs = clamp(nextRange.endMs, startMs + minDuration, durationMs.value)

  clipRange.value = {
    startMs,
    endMs,
  }

  const previewTarget = nextPreviewTimeMs ?? clamp(previewTimeMs.value, startMs, endMs)
  updatePreviewFrame(previewTarget)
}

function onTrackPointerDown(event: PointerEvent) {
  const target = event.target as HTMLElement | null
  if (target?.closest('[data-ignore-track-click]')) return
  updatePreviewFrame(getTimeFromClientX(event.clientX))
}

function startSelectionDrag(mode: DragMode, event: PointerEvent) {
  if (durationMs.value <= 0) return

  dragState = {
    didMove: false,
    mode,
    startClientX: event.clientX,
    range: { ...clipRange.value },
    previewTimeMs: previewTimeMs.value,
  }

  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', stopSelectionDrag)
}

function startSelectionInteraction(mode: DragMode, event: PointerEvent) {
  startSelectionDrag(mode, event)
}

function onPointerMove(event: PointerEvent) {
  if (!dragState || durationMs.value <= 0) return

  const rect = getTrackRect()
  if (!rect || rect.width <= 0) return

  const timePerPixel = durationMs.value / rect.width
  const deltaMs = (event.clientX - dragState.startClientX) * timePerPixel
  const selectedDuration = dragState.range.endMs - dragState.range.startMs

  if (dragState.mode === 'move') {
    if (!dragState.didMove && Math.abs(event.clientX - dragState.startClientX) < 4) {
      return
    }

    dragState.didMove = true
    const nextStart = clamp(
      dragState.range.startMs + deltaMs,
      0,
      durationMs.value - selectedDuration,
    )
    const offset = dragState.previewTimeMs - dragState.range.startMs
    applyClipRange(
      {
        startMs: nextStart,
        endMs: nextStart + selectedDuration,
      },
      nextStart + offset,
    )
    return
  }

  if (dragState.mode === 'resize-left') {
    const nextStart = clamp(
      dragState.range.startMs + deltaMs,
      0,
      dragState.range.endMs - props.minDurationMs,
    )
    applyClipRange(
      {
        startMs: nextStart,
        endMs: dragState.range.endMs,
      },
      nextStart,
    )
    return
  }

  const nextEnd = clamp(
    dragState.range.endMs + deltaMs,
    dragState.range.startMs + props.minDurationMs,
    durationMs.value,
  )

  applyClipRange(
    {
      startMs: dragState.range.startMs,
      endMs: nextEnd,
    },
  )
}

function stopSelectionDrag(event?: PointerEvent) {
  if (dragState?.mode === 'move' && !dragState.didMove) {
    updatePreviewFrame(getTimeFromClientX(event?.clientX ?? dragState.startClientX))
  }

  dragState = null
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', stopSelectionDrag)
}

function syncViewport() {
  viewport.value = {
    width: window.innerWidth,
    height: window.innerHeight,
  }
}

async function generateTimelineThumbnails() {
  const jobId = ++thumbnailJobId
  const source = props.videoSrc
  if (!source || durationMs.value <= 0) {
    thumbnailFrames.value = []
    return
  }

  try {
    const helperVideo = document.createElement('video')
    helperVideo.muted = true
    helperVideo.playsInline = true
    helperVideo.preload = 'auto'
    if (!source.startsWith('blob:') && !source.startsWith('data:')) {
      helperVideo.crossOrigin = 'anonymous'
    }

    const loadPromise = new Promise<void>((resolve, reject) => {
      helperVideo.onloadedmetadata = () => resolve()
      helperVideo.onerror = () => reject(new Error('无法生成时间轴缩略图'))
    })

    helperVideo.src = source
    await loadPromise

    const canvas = document.createElement('canvas')
    const ratio = helperVideo.videoWidth && helperVideo.videoHeight
      ? helperVideo.videoWidth / helperVideo.videoHeight
      : 16 / 9
    canvas.width = 120
    canvas.height = Math.max(40, Math.round(canvas.width / ratio))
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      thumbnailFrames.value = []
      return
    }

    const frames: string[] = []
    const safeDuration = helperVideo.duration || durationMs.value / 1000
    const seekTargets = Array.from({ length: thumbnailCount }, (_, index) => {
      const segmentSize = safeDuration / thumbnailCount
      const segmentCenter = segmentSize * index + segmentSize / 2
      const leadingPadding = Math.min(0.12, Math.max(segmentSize * 0.35, 0.04))
      const trailingPadding = Math.min(0.12, Math.max(segmentSize * 0.35, 0.04))
      return clamp(
        segmentCenter,
        Math.min(leadingPadding, Math.max(safeDuration - 0.05, 0)),
        Math.max(safeDuration - trailingPadding, 0),
      )
    })

    for (const seekTarget of seekTargets) {
      await new Promise<void>((resolve, reject) => {
        if (Math.abs(helperVideo.currentTime - seekTarget) <= 0.01) {
          resolve()
          return
        }
        helperVideo.onseeked = () => resolve()
        helperVideo.onerror = () => reject(new Error('时间轴缩略图 seek 失败'))
        helperVideo.currentTime = seekTarget
      })

      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(helperVideo, 0, 0, canvas.width, canvas.height)
      frames.push(canvas.toDataURL('image/jpeg', 0.72))
    }

    if (jobId === thumbnailJobId) {
      thumbnailFrames.value = frames
    }
  } catch {
    if (jobId === thumbnailJobId) {
      thumbnailFrames.value = []
    }
  }
}

function onVideoLoadedMetadata(event: Event) {
  const video = event.target as HTMLVideoElement
  const duration = Math.max(0, Math.round((video.duration || 0) * 1000))
  durationMs.value = duration

  if (video.videoWidth && video.videoHeight) {
    videoAspectRatio.value = video.videoWidth / video.videoHeight
  }

  const fullRange = {
    startMs: 0,
    endMs: duration,
  }

  clipRange.value = fullRange
  updatePreviewFrame(clamp(props.initialPreviewTimeMs, 0, duration))
  void generateTimelineThumbnails()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('cancel')
  }
  if (event.key === 'Enter' && canConfirm.value) {
    event.preventDefault()
    emit('confirm', clipRange.value)
  }
}

onMounted(() => {
  window.addEventListener('resize', syncViewport)
  window.addEventListener('keydown', onKeydown)
  resizeObserver = new ResizeObserver(() => {
    syncViewport()
  })
  if (timelineTrackRef.value) resizeObserver.observe(timelineTrackRef.value)

  nextTick(() => {
    requestAnimationFrame(() => {
      isEntered.value = true
    })
  })
})

watch(
  () => props.videoSrc,
  () => {
    thumbnailFrames.value = []
    thumbnailJobId += 1
  },
)

watch(
  () => previewTimeMs.value,
  value => {
    const video = previewVideoRef.value
    if (!video || durationMs.value <= 0) return
    const nextTime = clamp(value / 1000, 0, durationMs.value / 1000)
    if (Math.abs(video.currentTime - nextTime) > 0.01) {
      video.currentTime = nextTime
    }
  },
)

onBeforeUnmount(() => {
  stopSelectionDrag()
  window.removeEventListener('resize', syncViewport)
  window.removeEventListener('keydown', onKeydown)
  resizeObserver?.disconnect()
  resizeObserver = null
})
</script>
