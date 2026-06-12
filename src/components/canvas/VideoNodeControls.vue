<template>
  <div class="video-node-controls pointer-events-none absolute inset-0 z-10 flex flex-col">
    <button
      type="button"
      class="video-node-controls__mute nodrag nopan pointer-events-auto absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/50 text-white"
      :title="isMuted ? '取消静音' : '静音'"
      @mousedown.stop
      @click.stop="toggleMute"
    >
      <svg v-if="isMuted" viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M11 5L6 9H3v6h3l5 4V5z" />
        <path d="M15 9l4 4M19 9l-4 4" stroke-linecap="round" />
      </svg>
      <svg v-else viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M11 5L6 9H3v6h3l5 4V5z" />
        <path d="M15 9a3 3 0 0 1 0 6" stroke-linecap="round" />
      </svg>
    </button>

    <div
      class="video-node-controls__bar nodrag nopan pointer-events-auto mt-auto bg-gradient-to-t from-black/80 to-transparent px-1.5 pb-1.5 pt-4"
      @mousedown.stop
      @click.stop
    >
      <div v-if="clipMode" class="mb-2 rounded-lg border border-white/10 bg-black/35 px-2 py-2">
        <div class="mb-2 flex items-center justify-between gap-3 text-[10px] text-white/80">
          <span>剪辑区间</span>
          <span class="tabular-nums">
            {{ formatTime(clipStartSeconds) }} - {{ formatTime(clipEndSeconds) }}
            ({{ formatTime(clipDurationSeconds) }})
          </span>
        </div>

        <div class="relative h-5">
          <div class="absolute left-0 right-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-white/20" />
          <div
            class="absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-sky-400"
            :style="clipSelectionStyle"
          />

          <input
            :value="clipStartSeconds"
            type="range"
            class="video-node-controls__clip-range absolute inset-0 h-full w-full cursor-pointer"
            min="0"
            :max="duration || 0"
            step="0.01"
            @input="onClipStartInput"
          />
          <input
            :value="clipEndSeconds"
            type="range"
            class="video-node-controls__clip-range absolute inset-0 h-full w-full cursor-pointer"
            min="0"
            :max="duration || 0"
            step="0.01"
            @input="onClipEndInput"
          />

          <div
            class="pointer-events-none absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/90 bg-sky-400 shadow-sm"
            :style="{ left: `${clipStartPercent}%` }"
          />
          <div
            class="pointer-events-none absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/90 bg-sky-400 shadow-sm"
            :style="{ left: `${clipEndPercent}%` }"
          />
        </div>

        <div class="mt-2 flex items-center justify-end gap-1.5">
          <button
            type="button"
            class="rounded-md border border-white/10 px-2 py-1 text-[10px] text-white/80 transition hover:bg-white/10 hover:text-white"
            @click.stop="emit('clip-cancel')"
          >
            取消
          </button>
          <button
            type="button"
            class="rounded-md bg-sky-500 px-2 py-1 text-[10px] font-medium text-white transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-zinc-600 disabled:text-white/60"
            :disabled="!canConfirmClip"
            @click.stop="emit('clip-confirm')"
          >
            确认
          </button>
        </div>
      </div>

      <div class="flex min-w-0 items-center gap-1">
        <button
          type="button"
          class="flex h-5 w-5 shrink-0 items-center justify-center text-white"
          :title="isPlaying ? '暂停' : '播放'"
          @click.stop="togglePlay"
        >
          <svg v-if="isPlaying" viewBox="0 0 24 24" width="11" height="11" fill="currentColor">
            <rect x="6" y="5" width="3" height="14" rx="0.5" />
            <rect x="15" y="5" width="3" height="14" rx="0.5" />
          </svg>
          <svg v-else viewBox="0 0 24 24" width="11" height="11" fill="currentColor" class="ml-px">
            <path d="M8 5v14l11-7z" />
          </svg>
        </button>

        <span class="shrink-0 text-[10px] leading-none tabular-nums text-white/95">
          {{ formatTime(currentTime) }}
        </span>

        <div class="relative h-3 min-w-0 flex-1">
          <div class="absolute left-0 right-0 top-1/2 h-[2px] -translate-y-1/2 rounded-full bg-white/30">
            <div
              class="h-full rounded-full bg-white"
              :style="{ width: `${progressPercent}%` }"
            />
          </div>
          <input
            v-model.number="seekValue"
            type="range"
            class="video-node-controls__seek-range absolute inset-0 h-full w-full cursor-pointer opacity-0"
            min="0"
            :max="duration || 0"
            step="0.01"
            @input="onSeek"
          />
          <div
            class="pointer-events-none absolute top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-white shadow-sm"
            :style="{ left: `clamp(0px, calc(${progressPercent}% - 4px), calc(100% - 8px))` }"
          />
        </div>

        <span class="shrink-0 text-[10px] leading-none tabular-nums text-white/95">
          {{ formatTime(duration) }}
        </span>

        <button
          type="button"
          class="flex h-5 w-5 shrink-0 items-center justify-center text-white"
          title="全屏"
          @click.stop="toggleFullscreen"
        >
          <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M16 21h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import type { VideoClipRange } from '@/types/canvas'

const props = withDefaults(defineProps<{
  video: HTMLVideoElement | null
  container: HTMLElement | null
  clipMode?: boolean
  clipRange?: VideoClipRange | null
  clipMinDurationMs?: number
}>(), {
  clipMode: false,
  clipRange: null,
  clipMinDurationMs: 100,
})

const emit = defineEmits<{
  'update:clip-range': [range: VideoClipRange]
  'clip-confirm': []
  'clip-cancel': []
}>()

const isPlaying = ref(false)
const isMuted = ref(true)
const currentTime = ref(0)
const duration = ref(0)
const seekValue = ref(0)

const clipStartSeconds = computed(() => (props.clipRange?.startMs ?? 0) / 1000)
const clipEndSeconds = computed(() => {
  if (props.clipRange) return props.clipRange.endMs / 1000
  return duration.value
})
const clipDurationSeconds = computed(() => Math.max(0, clipEndSeconds.value - clipStartSeconds.value))
const clipStartPercent = computed(() => {
  if (!duration.value) return 0
  return Math.max(0, Math.min(100, (clipStartSeconds.value / duration.value) * 100))
})
const clipEndPercent = computed(() => {
  if (!duration.value) return 100
  return Math.max(0, Math.min(100, (clipEndSeconds.value / duration.value) * 100))
})
const clipSelectionStyle = computed(() => ({
  left: `${clipStartPercent.value}%`,
  width: `${Math.max(0, clipEndPercent.value - clipStartPercent.value)}%`,
}))
const canConfirmClip = computed(() => (
  Boolean(props.clipRange) &&
  props.clipRange!.endMs - props.clipRange!.startMs >= props.clipMinDurationMs &&
  duration.value > 0
))

const progressPercent = computed(() => {
  if (!duration.value) return 0
  return Math.min(100, (currentTime.value / duration.value) * 100)
})

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00.0'
  const minutes = Math.floor(seconds / 60)
  const remain = seconds - minutes * 60
  const wholeSeconds = Math.floor(remain)
  const decimal = Math.floor((remain - wholeSeconds) * 10)
  return `${minutes}:${String(wholeSeconds).padStart(2, '0')}.${decimal}`
}

function syncFromVideo(video: HTMLVideoElement) {
  isPlaying.value = !video.paused
  isMuted.value = video.muted
  currentTime.value = video.currentTime
  duration.value = video.duration || 0
  seekValue.value = video.currentTime
}

function togglePlay() {
  const video = props.video
  if (!video) return

  if (props.clipMode && video.currentTime >= clipEndSeconds.value) {
    video.currentTime = clipStartSeconds.value
  }

  if (video.paused) void video.play()
  else video.pause()
}

function toggleMute() {
  const video = props.video
  if (!video) return
  video.muted = !video.muted
  isMuted.value = video.muted
}

function onSeek() {
  const video = props.video
  if (!video) return
  video.currentTime = seekValue.value
  currentTime.value = seekValue.value
}

function emitClipRange(startSeconds: number, endSeconds: number) {
  emit('update:clip-range', {
    startMs: Math.round(startSeconds * 1000),
    endMs: Math.round(endSeconds * 1000),
  })
}

function onClipStartInput(event: Event) {
  const video = props.video
  const value = Number((event.target as HTMLInputElement).value)
  const minDurationSeconds = props.clipMinDurationMs / 1000
  const nextStart = Math.min(value, Math.max(0, clipEndSeconds.value - minDurationSeconds))
  emitClipRange(nextStart, clipEndSeconds.value)
  if (video) {
    video.currentTime = nextStart
    currentTime.value = nextStart
  }
}

function onClipEndInput(event: Event) {
  const video = props.video
  const value = Number((event.target as HTMLInputElement).value)
  const minDurationSeconds = props.clipMinDurationMs / 1000
  const nextEnd = Math.max(value, Math.min(duration.value, clipStartSeconds.value + minDurationSeconds))
  emitClipRange(clipStartSeconds.value, nextEnd)
  if (video) {
    video.currentTime = nextEnd
    currentTime.value = nextEnd
  }
}

async function toggleFullscreen() {
  const target = props.container ?? props.video
  if (!target) return
  if (document.fullscreenElement) {
    await document.exitFullscreen()
    return
  }
  await target.requestFullscreen()
}

let boundVideo: HTMLVideoElement | null = null

function bindVideo(video: HTMLVideoElement) {
  unbindVideo()
  boundVideo = video
  syncFromVideo(video)

  video.addEventListener('timeupdate', onTimeUpdate)
  video.addEventListener('loadedmetadata', onLoadedMetadata)
  video.addEventListener('durationchange', onLoadedMetadata)
  video.addEventListener('play', onPlay)
  video.addEventListener('pause', onPause)
}

function unbindVideo() {
  if (!boundVideo) return
  boundVideo.removeEventListener('timeupdate', onTimeUpdate)
  boundVideo.removeEventListener('loadedmetadata', onLoadedMetadata)
  boundVideo.removeEventListener('durationchange', onLoadedMetadata)
  boundVideo.removeEventListener('play', onPlay)
  boundVideo.removeEventListener('pause', onPause)
  boundVideo = null
}

function onTimeUpdate() {
  if (!boundVideo) return
  currentTime.value = boundVideo.currentTime
  seekValue.value = boundVideo.currentTime

  if (props.clipMode && boundVideo.currentTime >= clipEndSeconds.value) {
    boundVideo.pause()
    boundVideo.currentTime = clipStartSeconds.value
    currentTime.value = clipStartSeconds.value
    seekValue.value = clipStartSeconds.value
  }
}

function onLoadedMetadata() {
  if (!boundVideo) return
  duration.value = boundVideo.duration || 0
  seekValue.value = boundVideo.currentTime
}

function onPlay() {
  isPlaying.value = true
}

function onPause() {
  isPlaying.value = false
}

watch(
  () => props.video,
  video => {
    if (video) bindVideo(video)
    else unbindVideo()
  },
  { immediate: true },
)

watch(
  () => props.clipMode,
  active => {
    if (!active || !props.video) return
    props.video.pause()
    props.video.currentTime = clipStartSeconds.value
    currentTime.value = clipStartSeconds.value
    seekValue.value = clipStartSeconds.value
  },
)

onUnmounted(unbindVideo)
</script>

<style scoped>
.video-node-controls__clip-range {
  appearance: none;
  background: transparent;
}

.video-node-controls__clip-range::-webkit-slider-thumb {
  appearance: none;
  height: 14px;
  width: 14px;
  border-radius: 9999px;
  background: transparent;
}

.video-node-controls__clip-range::-moz-range-thumb {
  height: 14px;
  width: 14px;
  border: none;
  border-radius: 9999px;
  background: transparent;
}
</style>
