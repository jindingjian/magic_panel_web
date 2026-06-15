<script setup lang="ts">
import {
  Message,
  MessageContent,
} from '@/components/ai-elements/message'
import type { ChatAttachment, ChatContextNode } from '@/types/chat'
import { FileTextIcon, ImageIcon, Music2Icon, PaperclipIcon, VideoIcon } from 'lucide-vue-next'
import { computed } from 'vue'

interface Props {
  content: string
  attachments?: ChatAttachment[]
  contextNodes?: ChatContextNode[]
}

const props = defineProps<Props>()

function isImage(attachment: ChatAttachment): boolean {
  return attachment.mediaType.startsWith('image/')
}

function isVideo(attachment: ChatAttachment): boolean {
  return attachment.mediaType.startsWith('video/')
}

function iconFor(attachment: ChatAttachment) {
  if (attachment.mediaType.startsWith('video/')) return VideoIcon
  if (attachment.mediaType.startsWith('audio/')) return Music2Icon
  if (attachment.mediaType.startsWith('application/') || attachment.mediaType.startsWith('text/')) {
    return FileTextIcon
  }
  return PaperclipIcon
}

function contextIconFor(node: ChatContextNode) {
  if (node.kind === 'image') return ImageIcon
  if (node.kind === 'video') return VideoIcon
  return FileTextIcon
}

const hasContent = computed(() => props.content.trim().length > 0)
</script>

<template>
  <Message from="user">
    <MessageContent
      class="max-w-[86%] rounded-2xl rounded-br-md  bg-emerald-300/10 px-4 py-3 text-sm leading-7 text-foreground shadow-sm backdrop-blur sm:max-w-[72%]"
    >
      <div
        v-if="attachments?.length || contextNodes?.length"
        class="mb-3 flex flex-wrap gap-2"
      >
        <div
          v-for="node in contextNodes"
          :key="`context-${node.id}`"
          class="relative size-16 overflow-hidden rounded-xl bg-black/25 ring-1 ring-emerald-300/35"
          :title="node.title"
        >
          <img
            v-if="node.kind === 'image' && node.url"
            :alt="node.title || '画布图片'"
            class="size-full object-cover"
            :src="node.url"
          >
          <video
            v-else-if="node.kind === 'video' && node.url"
            class="size-full object-cover"
            muted
            playsinline
            :src="node.url"
          />
          <div
            v-else
            class="flex size-full items-center justify-center"
          >
            <component
              :is="contextIconFor(node)"
              class="size-6 text-emerald-100/80"
            />
          </div>
          <span class="absolute bottom-1 left-1 rounded bg-emerald-400/90 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-black">
            画布
          </span>
        </div>
        <div
          v-for="attachment in attachments"
          :key="attachment.fileId || attachment.url || attachment.filename"
          class="size-16 overflow-hidden rounded-xl bg-black/25 ring-1 ring-white/10"
          :title="attachment.filename || attachment.mediaType"
        >
          <img
            v-if="isImage(attachment)"
            :alt="attachment.filename || '附件'"
            class="size-full object-cover"
            :src="attachment.url"
          >
          <video
            v-else-if="isVideo(attachment)"
            class="size-full object-cover"
            muted
            playsinline
            :src="attachment.url"
          />
          <div
            v-else
            class="flex size-full items-center justify-center"
          >
            <component
              :is="iconFor(attachment)"
              class="size-6 text-white/70"
            />
          </div>
        </div>
      </div>
      <span v-if="hasContent">{{ content }}</span>
    </MessageContent>
  </Message>
</template>
