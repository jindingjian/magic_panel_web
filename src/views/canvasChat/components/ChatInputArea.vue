<script setup lang="ts">
import {
  PromptInput,
  PromptInputBody,
  PromptInputTextarea,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputActionMenu,
  PromptInputActionMenuTrigger,
  PromptInputActionMenuContent,
  PromptInputActionAddAttachments,
} from '@/components/ai-elements/prompt-input'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { Switch } from '@/components/ui/switch'
import type { PromptInputMessage } from '@/components/ai-elements/prompt-input/types'
import type { ChatContextNode, ChatExpert, ChatMode, ChatSkill } from '@/types/chat'
import { Bot, MessageCircle, Sparkles, Loader2, MousePointer2 } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import ChatInputAttachments from './ChatInputAttachments.vue'

const emit = defineEmits<{
  (e: 'submit', payload: PromptInputMessage): void
  (e: 'beginCanvasContextPick'): void
  (e: 'update:chatMode', value: ChatMode): void
  (e: 'update:selectedSkillId', value: string): void
  (e: 'update:selectedExpertId', value: string): void
  (e: 'update:streamingEnabled', value: boolean): void
}>()

const contextNodes = defineModel<ChatContextNode[]>('contextNodes', {
  default: () => [],
})

interface Props {
  status?: 'ready' | 'streaming'
  chatMode?: ChatMode
  selectedSkillId?: string
  selectedExpertId?: string
  selectedSkill?: ChatSkill
  selectedExpert?: ChatExpert
  skills?: ChatSkill[]
  experts?: ChatExpert[]
  streamingEnabled?: boolean
  isCatalogLoading?: boolean
  disabled?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  status: 'ready',
  chatMode: 'chat',
  selectedSkillId: '',
  selectedExpertId: '',
  selectedSkill: undefined,
  selectedExpert: undefined,
  skills: () => [],
  experts: () => [],
  streamingEnabled: true,
  isCatalogLoading: false,
  disabled: false,
})

const inputError = ref('')
const isAttachmentUploadBlocked = ref(false)
const actionMenuOpen = ref(false)

const activeDescription = computed(() => {
  if (props.chatMode === 'skill') {
    if (props.isCatalogLoading) return '正在加载 Skill 列表...'
    return props.selectedSkill?.description || '选择一个 Skill 后，会按指定能力执行分析。'
  }
  if (props.chatMode === 'expert') {
    if (props.isCatalogLoading) return '正在加载 Expert 列表...'
    return props.selectedExpert?.description || '选择一个 Expert 后，会由专家编排对应 Skill 完成任务。'
  }
  return props.streamingEnabled
    ? '当前使用流式回复。'
    : '当前使用非流式回复。'
})

const streamingToggleDisabled = computed(() =>
  props.disabled || props.chatMode !== 'chat',
)

function handleSubmit(payload: PromptInputMessage) {
  if (isAttachmentUploadBlocked.value) {
    const message = '附件仍在上传中，或有附件上传失败，请处理后再发送'
    inputError.value = message
    throw new Error(message)
  }

  if (props.chatMode === 'skill' && !props.selectedSkillId) {
    const message = '请先选择一个 Skill'
    inputError.value = message
    throw new Error(message)
  }

  if (props.chatMode === 'expert' && !props.selectedExpertId) {
    const message = '请先选择一个 Expert'
    inputError.value = message
    throw new Error(message)
  }

  inputError.value = ''
  emit('submit', {
    ...payload,
    contextNodes: [...contextNodes.value],
  })
}

const FILE_TYPE_ERROR_MESSAGES: Record<string, string> = {
  accept: '不支持该文件类型，仅支持：PNG、JPG、WebP 图片，及 MP4、WebM、MOV 视频',
  max_file_size: '文件超出大小限制',
  max_files: '文件数量超出上限（最多 8 个）',
}

function handleInputError(error: { code: string, message: string }) {
  inputError.value = FILE_TYPE_ERROR_MESSAGES[error.code] ?? error.message
}

function handleUploadBlocked(value: boolean) {
  isAttachmentUploadBlocked.value = value
  if (!value && inputError.value.startsWith('附件')) {
    inputError.value = ''
  }
}

function handleUploadError(message: string) {
  inputError.value = message
}

function removeContextNode(id: string) {
  contextNodes.value = contextNodes.value.filter(node => node.id !== id)
}

function beginCanvasContextPick() {
  actionMenuOpen.value = false
  emit('beginCanvasContextPick')
}
</script>

<template>
  <div
    class="shrink-0 border-white/10 bg-background/95 px-2 pb-2 pt-2 backdrop-blur"
  >
    <div class="mx-auto w-full max-w-4xl">
      <PromptInput
        multiple
        accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime"
        :max-files="8"
        :convert-files-to-data-urls="false"
        class="overflow-visible rounded-2xl border border-white/12 bg-white/[0.055] shadow-[0_18px_60px_rgba(0,0,0,0.28)]"
        @submit="handleSubmit"
        @error="handleInputError"
      >
        <ChatInputAttachments
          :context-nodes="contextNodes"
          @update:upload-blocked="handleUploadBlocked"
          @upload-error="handleUploadError"
          @remove-context-node="removeContextNode"
        />

        <PromptInputBody>
          <PromptInputTextarea
            placeholder="描述你的场景、问题或参考目标..."
            class="min-h-16 resize-none bg-transparent px-3 pt-3 pb-2 text-sm leading-6 text-foreground placeholder:text-muted-foreground/55"
          />
        </PromptInputBody>

        <PromptInputFooter class="flex flex-wrap items-center justify-between gap-2 px-1.5 pb-1.5 pt-1">
          <div class="flex min-w-0 flex-wrap items-center gap-2">
            <div class="flex h-8 items-center rounded-lg bg-white/[0.06] p-0.5 ring-1 ring-white/10">
              <Tooltip>
                <TooltipTrigger as-child>
                  <button
                    type="button"
                    :aria-pressed="chatMode === 'chat'"
                    :disabled="disabled"
                    :class="[
                      'flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-45',
                      chatMode === 'chat'
                        ? 'bg-white/14 text-white shadow-sm'
                        : 'text-white/48 hover:bg-white/[0.08] hover:text-white/78',
                    ]"
                    @click="emit('update:chatMode', 'chat')"
                  >
                    <MessageCircle class="size-3.5" />
                    <span>Chat</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top">普通聊天</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger as-child>
                  <button
                    type="button"
                    :aria-pressed="chatMode === 'skill'"
                    :disabled="disabled"
                    :class="[
                      'flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-45',
                      chatMode === 'skill'
                        ? 'bg-amber-300/18 text-amber-100 shadow-sm'
                        : 'text-white/48 hover:bg-white/[0.08] hover:text-white/78',
                    ]"
                    @click="emit('update:chatMode', 'skill')"
                  >
                    <Sparkles class="size-3.5" />
                    <span>Skill</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top">执行指定 Skill</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger as-child>
                  <button
                    type="button"
                    :aria-pressed="chatMode === 'expert'"
                    :disabled="disabled"
                    :class="[
                      'flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-45',
                      chatMode === 'expert'
                        ? 'bg-emerald-300/18 text-emerald-100 shadow-sm'
                        : 'text-white/48 hover:bg-white/[0.08] hover:text-white/78',
                    ]"
                    @click="emit('update:chatMode', 'expert')"
                  >
                    <Bot class="size-3.5" />
                    <span>Expert</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top">由 Expert 编排分析</TooltipContent>
              </Tooltip>
            </div>

            <div
              v-if="chatMode === 'skill'"
              class="flex h-8 items-center gap-2 rounded-lg border border-white/10 bg-white/[0.06] px-2"
            >
              <Loader2
                v-if="isCatalogLoading"
                class="size-3.5 animate-spin text-white/42"
              />
              <select
                :value="selectedSkillId"
                :disabled="disabled || isCatalogLoading || skills.length === 0"
                class="h-7 max-w-52 rounded-md bg-transparent pr-6 text-xs font-medium text-white/82 outline-none disabled:opacity-45"
                aria-label="选择 Skill"
                @change="emit('update:selectedSkillId', ($event.target as HTMLSelectElement).value)"
              >
                <option value="" class="bg-[#17191d] text-white">选择 Skill</option>
                <option
                  v-for="skill in skills"
                  :key="skill.skillId"
                  :value="skill.skillId"
                  class="bg-[#17191d] text-white"
                >
                  {{ skill.name }}
                </option>
              </select>
            </div>

            <div
              v-if="chatMode === 'expert'"
              class="flex h-8 items-center gap-2 rounded-lg border border-white/10 bg-white/[0.06] px-2"
            >
              <Loader2
                v-if="isCatalogLoading"
                class="size-3.5 animate-spin text-white/42"
              />
              <select
                :value="selectedExpertId"
                :disabled="disabled || isCatalogLoading || experts.length === 0"
                class="h-7 max-w-52 rounded-md bg-transparent pr-6 text-xs font-medium text-white/82 outline-none disabled:opacity-45"
                aria-label="选择 Expert"
                @change="emit('update:selectedExpertId', ($event.target as HTMLSelectElement).value)"
              >
                <option value="" class="bg-[#17191d] text-white">选择 Expert</option>
                <option
                  v-for="expert in experts"
                  :key="expert.id"
                  :value="expert.id"
                  class="bg-[#17191d] text-white"
                >
                  {{ expert.name }}
                </option>
              </select>
            </div>

            <PromptInputActionMenu v-model:open="actionMenuOpen">
              <PromptInputActionMenuTrigger
                variant="ghost"
                size="icon-sm"
                class="size-8 rounded-lg text-muted-foreground hover:bg-white/[0.07] hover:text-foreground"
                :disabled="disabled"
              />
              <PromptInputActionMenuContent
                class="w-56 space-y-2 border-white/12 bg-[#17191d] p-2 text-white shadow-[0_18px_50px_rgba(0,0,0,0.42)]"
              >
                <PromptInputActionAddAttachments
                  label="添加附件"
                  class="cursor-pointer rounded-md text-white/82 focus:bg-white/[0.08] focus:text-white"
                />

                <DropdownMenuItem
                  class="cursor-pointer rounded-md text-white/82 focus:bg-white/[0.08] focus:text-white"
                  @select="beginCanvasContextPick"
                >
                  <MousePointer2 class="mr-2 size-4" />
                  从画布添加
                </DropdownMenuItem>

                <DropdownMenuSeparator class="bg-white/10" />

                <div class="flex items-center justify-between rounded-md px-2 py-1.5">
                  <div>
                    <div class="text-xs font-medium text-white/84">流式回复</div>
                    <div class="text-[11px] text-white/38">
                      {{ chatMode === 'chat' ? '仅普通聊天支持切换' : 'Skill / Expert 固定使用流式接口' }}
                    </div>
                  </div>
                  <Switch
                    :checked="streamingEnabled"
                    :disabled="streamingToggleDisabled"
                    class="data-[state=checked]:bg-emerald-300 data-[state=unchecked]:bg-white/20"
                    @update:checked="emit('update:streamingEnabled', Boolean($event))"
                  />
                </div>
              </PromptInputActionMenuContent>
            </PromptInputActionMenu>
          </div>

          <div class="flex items-center gap-1">
            <PromptInputSubmit
              :status="status"
              :disabled="disabled || isAttachmentUploadBlocked"
              class="size-8 rounded-lg bg-foreground text-background shadow-sm hover:bg-foreground/90 disabled:opacity-40"
            />
          </div>
        </PromptInputFooter>
      </PromptInput>

      <p
        class="mt-2 px-2 text-[11px] font-medium text-white/40"
      >
        {{ activeDescription }}
      </p>

      <p
        v-if="inputError"
        class="mt-1 px-2 text-xs font-medium text-red-300/90"
      >
        {{ inputError }}
      </p>
    </div>
  </div>
</template>
