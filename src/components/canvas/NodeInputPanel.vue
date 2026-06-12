<template>
  <div
    class="input-panel nodrag nopan nowheel relative w-[min(480px,calc(100vw-32px))] overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-[0_20px_50px_rgba(0,0,0,0.55)]"
    :class="{ 'pointer-events-auto': floating }"
    :style="floating ? panelStyle : undefined"
    @mousedown.stop
    @click.stop
  >
    <button
      type="button"
      class="absolute right-3 top-3 z-10 flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 transition hover:bg-white/5 hover:text-zinc-400"
      title="展开"
    >
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
      </svg>
    </button>

    <div class="ui-scrollbar flex items-center gap-2 overflow-x-auto px-3.5 pb-2 pt-3.5 pr-10">
      <CanvasUpstreamAttachmentTile
        v-for="attachment in upstreamAttachments"
        :key="attachment.id"
        :attachment="attachment"
        @remove="$emit('remove-attachment', $event)"
      />
      <button
        type="button"
        class="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/[0.08] text-2xl text-white/60 ring-1 ring-white/10 transition hover:bg-white/[0.11] hover:text-white/80 hover:ring-white/20"
        :title="`添加${refLabel}`"
        @click="openMentionPicker"
      >
        +
      </button>
    </div>

    <CanvasPromptEditor
      ref="promptEditorRef"
      :model-value="prompt"
      :attachments="upstreamAttachments"
      :disabled="loading"
      @update:model-value="$emit('update:prompt', $event)"
      @mention-query="onMentionQuery"
      @keydown="onEditorKeydown"
    />

    <div
      v-if="errorMessage"
      class="border-t border-red-500/20 bg-red-500/10 px-3.5 py-2 text-xs leading-5 text-red-200"
    >
      {{ errorMessage }}
    </div>

    <Popover v-model:open="mentionOpen">
      <PopoverTrigger as-child>
        <span
          aria-hidden="true"
          class="pointer-events-none absolute left-3.5 top-[74px] size-px"
        />
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        :side-offset="10"
        class="w-[min(340px,calc(100vw-32px))] overflow-hidden rounded-xl border-zinc-700 bg-[#303030] p-0 text-zinc-100 shadow-[0_20px_50px_rgba(0,0,0,0.55)]"
        @open-auto-focus.prevent
        @close-auto-focus.prevent
      >
        <div class="border-b border-white/10 p-3">
          <div class="flex h-9 items-center gap-2 rounded-lg bg-white/[0.06] px-3 ring-1 ring-white/10">
            <Search class="size-4 shrink-0 text-zinc-500" />
            <input
              ref="mentionSearchRef"
              :value="mentionQuery"
              class="min-w-0 flex-1 bg-transparent text-sm text-zinc-100 outline-none placeholder:text-zinc-500"
              placeholder="搜索画布节点"
              @input="onMentionSearchInput"
              @keydown="onMentionSearchKeydown"
            >
          </div>
        </div>

        <div class="ui-scrollbar max-h-[320px] overflow-y-auto p-2">
          <template v-for="group in mentionCandidateGroups" :key="group.label">
            <p class="px-2 pb-1.5 pt-2 text-[11px] font-semibold text-zinc-500">
              {{ group.label }}
            </p>
            <button
              v-for="candidate in group.candidates"
              :key="candidate.id"
              type="button"
              class="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition hover:bg-white/[0.08]"
              :class="{ 'bg-white/[0.08]': candidate.id === highlightedMentionId }"
              @mouseenter="highlightedMentionId = candidate.id"
              @click="selectMention(candidate)"
            >
              <span class="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/[0.08] ring-1 ring-white/10">
                <img
                  v-if="candidate.kind === 'image' && candidate.url"
                  :src="candidate.url"
                  :alt="candidate.title"
                  class="size-full object-cover"
                >
                <video
                  v-else-if="candidate.kind === 'video' && candidate.url"
                  :src="candidate.url"
                  class="size-full object-cover"
                  muted
                  playsinline
                  preload="metadata"
                />
                <component :is="mentionIcon(candidate.kind)" v-else class="size-4.5 text-zinc-300" />
              </span>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm font-medium text-zinc-100">{{ candidate.title || mentionKindLabel(candidate.kind) }}</span>
                <span class="block truncate text-xs text-zinc-500">{{ mentionDescription(candidate) }}</span>
              </span>
              <Check
                class="size-4 shrink-0 text-sky-400"
              />
            </button>
          </template>

          <div
            v-if="filteredMentionCandidates.length === 0"
            class="flex h-24 items-center justify-center text-sm text-zinc-500"
          >
            没有找到可引用的节点
          </div>
        </div>
      </PopoverContent>
    </Popover>

    <div class="flex items-center justify-between gap-2 border-t border-zinc-800/80 bg-zinc-950/50 px-3.5 py-2.5">
      <div class="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <button type="button" class="truncate text-xs font-medium text-zinc-300 transition hover:text-white">
          {{ modelLabel }}
        </button>
        <DropdownMenu v-if="kind === 'image'">
          <DropdownMenuTrigger as-child>
            <button
              type="button"
              class="flex h-7 items-center gap-1 rounded-md px-2 text-xs text-zinc-400 transition hover:bg-white/5 hover:text-zinc-200"
              title="选择图片比例"
            >
              <Ratio class="size-3.5" :stroke-width="1.8" />
              <span>{{ aspectRatio }}</span>
              <ChevronDown class="size-3" :stroke-width="1.8" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="top"
            align="start"
            :side-offset="8"
            class="min-w-[112px] border-zinc-700 bg-zinc-900/95 p-1 text-zinc-200 shadow-xl shadow-black/40 backdrop-blur-sm"
          >
            <DropdownMenuItem
              v-for="ratio in aspectRatioOptions"
              :key="ratio"
              class="cursor-pointer justify-between rounded-md px-2 py-1.5 text-xs text-zinc-200 focus:bg-zinc-800 focus:text-zinc-50"
              @select="$emit('update:aspect-ratio', ratio)"
            >
              {{ ratio }}
              <Check v-if="ratio === aspectRatio" class="size-3.5 text-sky-400" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <button
          type="button"
          class="flex items-center gap-1 truncate text-xs text-zinc-500 transition hover:text-zinc-300"
        >
          {{ specLabel }}
        </button>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <!-- <button
          type="button"
          class="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-white/5 hover:text-zinc-300"
          title="语音输入"
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75">
            <path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v5a3 3 0 0 0 3 3z" />
            <path d="M19 11v1a7 7 0 0 1-14 0v-1M12 18v3" stroke-linecap="round" />
          </svg>
        </button>
        <button
          type="button"
          class="rounded-md px-2 py-1 text-xs text-zinc-500 transition hover:bg-white/5 hover:text-zinc-300"
        >
          1x
        </button> -->
        <div class="flex items-center gap-1 text-xs text-zinc-500">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" class="text-zinc-600">
            <circle cx="8" cy="8" r="6" opacity="0.3" />
            <path d="M8 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0 1.5v2.5l2 1" />
          </svg>
          <span>{{ credits }}</span>
        </div>
        <button
          type="button"
          class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition"
          :class="submitButtonClass"
          title="生成"
          :disabled="loading"
          :aria-busy="loading"
          @click="$emit('submit')"
        >
          <svg
            v-if="loading"
            class="animate-spin"
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <circle cx="12" cy="12" r="9" stroke-opacity="0.25" />
            <path d="M12 3a9 9 0 0 1 9 9" />
          </svg>
          <svg v-else viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5">
            <path d="M12 19V5M5 12l7-7 7 7" />
          </svg>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue'
import {
  Check,
  ChevronDown,
  FileTextIcon,
  ImageIcon,
  Ratio,
  Search,
  VideoIcon,
} from 'lucide-vue-next'
import CanvasPromptEditor from '@/components/canvas/CanvasPromptEditor.vue'
import CanvasUpstreamAttachmentTile from '@/components/canvas/CanvasUpstreamAttachmentTile.vue'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type {
  ImageAspectRatio,
  NodeKind,
  UpstreamAttachmentKind,
  UpstreamNodeAttachment,
} from '@/types/canvas'

const props = withDefaults(
  defineProps<{
    prompt?: string
    kind?: NodeKind
    aspectRatio?: ImageAspectRatio
    errorMessage?: string
    upstreamAttachments?: UpstreamNodeAttachment[]
    modelLabel?: string
    refLabel?: string
    specLabel?: string
    credits?: number
    autoFocus?: boolean
    floating?: boolean
    loading?: boolean
    panelStyle?: Record<string, string>
  }>(),
  {
    prompt: '',
    kind: 'text',
    aspectRatio: '1:1',
    errorMessage: '',
    upstreamAttachments: () => [],
    modelLabel: 'Seedance 2.0',
    refLabel: '全能参考',
    specLabel: '16:9 · 720p · 5s',
    credits: 120,
    autoFocus: true,
    floating: false,
    loading: false,
    panelStyle: () => ({}),
  }
)

const emit = defineEmits<{
  'update:prompt': [value: string]
  'update:aspect-ratio': [value: ImageAspectRatio]
  'remove-attachment': [nodeId: string]
  submit: []
}>()

interface PromptEditorExpose {
  focus: () => void
  replaceTextRange: (start: number, end: number, replacement?: string) => void
  insertReference: (start: number, end: number, nodeId: string) => void
}

const promptEditorRef = ref<PromptEditorExpose | null>(null)
const mentionSearchRef = ref<HTMLInputElement | null>(null)
const mentionOpen = ref(false)
const mentionQuery = ref('')
const mentionRange = ref<{ start: number; end: number } | null>(null)
const highlightedMentionId = ref<string | null>(null)
const aspectRatioOptions: ImageAspectRatio[] = ['1:1', '3:4', '4:3', '9:16', '16:9']
const filteredMentionCandidates = computed(() => {
  const query = mentionQuery.value.trim().toLocaleLowerCase()
  const candidates = props.upstreamAttachments.filter(
    attachment => attachment.kind === 'text' || attachment.kind === 'image' || attachment.kind === 'video',
  )
  return query
    ? candidates.filter(candidate =>
        [
          candidate.title,
          candidate.previewText,
          mentionKindLabel(candidate.kind),
        ].some(value => value.toLocaleLowerCase().includes(query)),
      )
    : candidates
})
const mentionCandidateGroups = computed(() =>
  filteredMentionCandidates.value.length > 0
    ? [{ label: '已连接附件', candidates: filteredMentionCandidates.value }]
    : [],
)

const submitButtonClass = computed(() =>
  props.loading
    ? 'cursor-not-allowed bg-zinc-800 text-zinc-500 ring-1 ring-white/10'
    : 'bg-zinc-700 text-zinc-200 hover:bg-zinc-600'
)

function onMentionQuery(payload: { query: string; start: number; end: number } | null) {
  if (!payload) {
    if (mentionRange.value !== null) closeMentionPicker()
    return
  }

  mentionRange.value = { start: payload.start, end: payload.end }
  mentionQuery.value = payload.query
  mentionOpen.value = true
  if (!filteredMentionCandidates.value.some(candidate => candidate.id === highlightedMentionId.value)) {
    highlightedMentionId.value = filteredMentionCandidates.value[0]?.id ?? null
  }
}

function openMentionPicker() {
  mentionRange.value = null
  mentionQuery.value = ''
  mentionOpen.value = true
  highlightedMentionId.value = filteredMentionCandidates.value[0]?.id ?? null
  nextTick(() => mentionSearchRef.value?.focus())
}

function closeMentionPicker() {
  mentionOpen.value = false
  mentionQuery.value = ''
  mentionRange.value = null
  highlightedMentionId.value = null
}

function onMentionSearchInput(event: Event) {
  mentionQuery.value = (event.target as HTMLInputElement).value
}

function mentionKindLabel(kind: UpstreamAttachmentKind) {
  if (kind === 'image') return '图片'
  if (kind === 'video') return '视频'
  return '文本'
}

function mentionIcon(kind: UpstreamAttachmentKind) {
  if (kind === 'image') return ImageIcon
  if (kind === 'video') return VideoIcon
  return FileTextIcon
}

function mentionDescription(candidate: UpstreamNodeAttachment) {
  if (candidate.kind === 'text') return candidate.previewText || '暂无文本内容'
  return candidate.url ? mentionKindLabel(candidate.kind) : `暂无${mentionKindLabel(candidate.kind)}内容`
}

function moveMentionHighlight(offset: number) {
  const candidates = filteredMentionCandidates.value
  if (!candidates.length) return
  const currentIndex = candidates.findIndex(candidate => candidate.id === highlightedMentionId.value)
  const baseIndex = currentIndex < 0 ? (offset > 0 ? -1 : 0) : currentIndex
  const nextIndex = (baseIndex + offset + candidates.length) % candidates.length
  highlightedMentionId.value = candidates[nextIndex]?.id ?? null
}

function selectHighlightedMention() {
  const candidate = filteredMentionCandidates.value.find(item => item.id === highlightedMentionId.value)
    ?? filteredMentionCandidates.value[0]
  if (candidate) selectMention(candidate)
}

function handleMentionNavigation(event: KeyboardEvent) {
  if (!mentionOpen.value) return false
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    moveMentionHighlight(1)
    return true
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault()
    moveMentionHighlight(-1)
    return true
  }
  if (event.key === 'Enter') {
    event.preventDefault()
    selectHighlightedMention()
    return true
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    closeMentionPicker()
    promptEditorRef.value?.focus()
    return true
  }
  return false
}

function onEditorKeydown(event: KeyboardEvent) {
  handleMentionNavigation(event)
}

function onMentionSearchKeydown(event: KeyboardEvent) {
  handleMentionNavigation(event)
}

async function selectMention(candidate: UpstreamNodeAttachment) {
  if (mentionRange.value) {
    const { start, end } = mentionRange.value
    promptEditorRef.value?.insertReference(start, end, candidate.id)
    closeMentionPicker()
    return
  }

  promptEditorRef.value?.insertReference(props.prompt.length, props.prompt.length, candidate.id)
  closeMentionPicker()
  await nextTick()
  promptEditorRef.value?.focus()
}

watch(
  () => props.autoFocus,
  async focus => {
    if (!focus) return
    await nextTick()
    promptEditorRef.value?.focus()
  },
  { immediate: true }
)

watch(filteredMentionCandidates, candidates => {
  if (!mentionOpen.value) return
  if (candidates.some(candidate => candidate.id === highlightedMentionId.value)) return
  highlightedMentionId.value = candidates[0]?.id ?? null
})
</script>
