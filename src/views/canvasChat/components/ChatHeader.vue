<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import type { ChatSession } from '@/types/chat'
import { History, PencilLine, SquarePen, Check, X } from 'lucide-vue-next'

const props = defineProps<{
  session?: ChatSession
  disabled?: boolean
}>()

const emit = defineEmits<{
  (e: 'open-history'): void
  (e: 'new-chat'): void
  (e: 'rename-title', value: string): void
  (e: 'close'): void
}>()

const isEditing = ref(false)
const draftTitle = ref('')

const title = computed(() => props.session?.title || '新会话')
const modeLabel = computed(() => {
  if (props.session?.mode === 'skill') return 'Skill'
  if (props.session?.mode === 'expert') return 'Expert'
  return 'Chat'
})

watch(
  () => props.session?.title,
  value => {
    draftTitle.value = value || '新会话'
  },
  { immediate: true },
)

function startEditing() {
  if (props.disabled) return
  draftTitle.value = title.value
  isEditing.value = true
}

function cancelEditing() {
  isEditing.value = false
  draftTitle.value = title.value
}

function submitEditing() {
  const next = draftTitle.value.trim()
  if (!next) {
    draftTitle.value = title.value
    isEditing.value = false
    return
  }
  emit('rename-title', next)
  isEditing.value = false
}
</script>

<template>
  <header class="flex h-14 shrink-0 items-center justify-between gap-3 bg-background px-3">
    <div class="min-w-0 flex-1">
      <div v-if="isEditing" class="flex items-center gap-2">
        <input
          v-model="draftTitle"
          class="h-8 min-w-0 flex-1 rounded-lg border border-white/10 bg-white/[0.06] px-3 text-sm font-semibold text-white outline-none ring-0 placeholder:text-white/35"
          maxlength="60"
          @keydown.enter.prevent="submitEditing"
          @keydown.esc.prevent="cancelEditing"
        >
        <button
          type="button"
          class="flex size-8 items-center justify-center rounded-lg text-white/68 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
          :disabled="disabled"
          aria-label="确认标题"
          @click="submitEditing"
        >
          <Check class="size-4" />
        </button>
        <button
          type="button"
          class="flex size-8 items-center justify-center rounded-lg text-white/48 transition hover:bg-white/[0.08] hover:text-white/85"
          aria-label="取消编辑标题"
          @click="cancelEditing"
        >
          <X class="size-4" />
        </button>
      </div>

      <div v-else class="flex min-w-0 items-center gap-2">
        <div class="min-w-0">
          <div class="truncate text-sm font-semibold text-white/86">{{ title }}</div>
          <div class="text-[11px] font-medium text-white/38">{{ modeLabel }}</div>
        </div>
        <Tooltip>
          <TooltipTrigger as-child>
            <button
              type="button"
              class="flex size-7 shrink-0 items-center justify-center rounded-lg text-white/36 transition hover:bg-white/[0.06] hover:text-white/72 disabled:opacity-40"
              :disabled="disabled"
              aria-label="编辑标题"
              @click="startEditing"
            >
              <PencilLine class="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent>编辑标题</TooltipContent>
        </Tooltip>
      </div>
    </div>

    <div class="flex items-center gap-1">
      <Tooltip>
        <TooltipTrigger as-child>
          <Button
            variant="ghost"
            size="icon"
            class="size-8 rounded-lg text-white/55 hover:bg-white/[0.06] hover:text-white/85"
            aria-label="历史记录"
            @click="emit('open-history')"
          >
            <History class="size-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>历史记录</TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger as-child>
          <Button
            variant="ghost"
            size="icon"
            class="size-8 rounded-lg text-white/55 hover:bg-white/[0.06] hover:text-white/85"
            aria-label="新建会话"
            @click="emit('new-chat')"
          >
            <SquarePen class="size-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>新建会话</TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger as-child>
          <Button
            variant="ghost"
            size="icon"
            class="size-8 rounded-lg text-white/55 hover:bg-white/[0.06] hover:text-white/85"
            aria-label="关闭"
            @click="emit('close')"
          >
            <X class="size-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>关闭</TooltipContent>
      </Tooltip>
    </div>
  </header>
</template>
