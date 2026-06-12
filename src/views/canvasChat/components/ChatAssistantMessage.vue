<script setup lang="ts">
import {
  Message,
  MessageContent,
  MessageResponse,
} from '@/components/ai-elements/message'
import {
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
} from '@/components/ai-elements/reasoning'
import type {
  ChatAttachment,
  ChatCheckerResult,
  ChatExpertStep,
  ChatRunStep,
  ToolEvent,
} from '@/types/chat'
import ChatToolCall from './ChatToolCall.vue'
import ChatRunMeta from './ChatRunMeta.vue'

interface Props {
  content: string
  reasoningContent?: string
  thinkingDisplay?: string
  attachments?: ChatAttachment[]
  toolEvents?: ToolEvent[]
  runSteps?: ChatRunStep[]
  checkerResult?: ChatCheckerResult
  expertSteps?: ChatExpertStep[]
  isStreaming?: boolean
}

defineProps<Props>()

function isImage(attachment: ChatAttachment) {
  return attachment.mediaType.startsWith('image/')
}

function isVideo(attachment: ChatAttachment) {
  return attachment.mediaType.startsWith('video/')
}
</script>

<template>
  <Message from="assistant" class="items-start">
    <MessageContent class="w-full gap-3 text-sm leading-7 text-foreground/90">
      <Reasoning
        v-if="reasoningContent"
        :is-streaming="isStreaming"
        :default-open="thinkingDisplay !== 'collapsed'"
        class="mb-0 rounded-xl border border-white/10 bg-white/[0.035] px-4 py-3"
      >
        <ReasoningTrigger class="text-xs" />
        <ReasoningContent
          :content="reasoningContent"
          class="mt-3 text-xs leading-6"
        />
      </Reasoning>

      <template v-if="toolEvents && toolEvents.length">
        <ChatToolCall
          v-for="(te, i) in toolEvents"
          :key="i"
          :event="te"
        />
      </template>

      <ChatRunMeta
        :run-steps="runSteps"
        :checker-result="checkerResult"
        :expert-steps="expertSteps"
      />

      <div
        v-if="isStreaming && !content && !reasoningContent && !(toolEvents && toolEvents.length)"
        class="inline-flex w-fit items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.035] px-4 py-3"
        role="status"
        aria-label="正在加载回复"
      >
        <span class="size-2 animate-bounce rounded-full bg-emerald-200/90" />
        <span
          class="size-2 animate-bounce rounded-full bg-emerald-200/70"
          style="animation-delay: 120ms"
        />
        <span
          class="size-2 animate-bounce rounded-full bg-emerald-200/50"
          style="animation-delay: 240ms"
        />
        <span class="sr-only">正在加载回复</span>
      </div>

      <MessageResponse
        v-if="content"
        :content="content"
      />

      <div
        v-if="attachments?.length"
        class="grid gap-2 sm:grid-cols-2"
      >
        <div
          v-for="attachment in attachments"
          :key="attachment.fileId || attachment.url || attachment.filename"
          class="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.035]"
        >
          <img
            v-if="isImage(attachment)"
            :alt="attachment.filename || '图片结果'"
            class="max-h-80 w-full object-cover"
            :src="attachment.url"
          >
          <video
            v-else-if="isVideo(attachment)"
            class="max-h-80 w-full bg-black object-contain"
            controls
            playsinline
            :src="attachment.url"
          />
        </div>
      </div>
    </MessageContent>
  </Message>
</template>
