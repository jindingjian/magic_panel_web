<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { FileTextIcon, ImageIcon, VideoIcon, X } from 'lucide-vue-next'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import type { UpstreamAttachmentKind, UpstreamNodeAttachment } from '@/types/canvas'

const props = defineProps<{
  attachment: UpstreamNodeAttachment
}>()

const emit = defineEmits<{
  remove: [nodeId: string]
}>()

const open = ref(false)
const videoRef = ref<HTMLVideoElement | null>(null)

const KIND_LABEL: Record<UpstreamAttachmentKind, string> = {
  text: '文本',
  image: '图片',
  video: '视频',
}

const ICON_MAP = {
  text: FileTextIcon,
  image: ImageIcon,
  video: VideoIcon,
} satisfies Record<UpstreamAttachmentKind, typeof FileTextIcon>

const label = computed(() => props.attachment.title || KIND_LABEL[props.attachment.kind])
const kindLabel = computed(() => KIND_LABEL[props.attachment.kind])
const iconComponent = computed(() => ICON_MAP[props.attachment.kind])
const title = computed(() => `上游${kindLabel.value} · ${label.value}`)
const previewText = computed(() => props.attachment.previewText.trim() || '暂无文本内容')
const hasMedia = computed(() => Boolean(props.attachment.url))

watch(open, async isOpen => {
  await nextTick()
  const video = videoRef.value
  if (!video) return

  if (isOpen) {
    await video.play().catch(() => {})
  } else {
    video.pause()
  }
})
</script>

<template>
  <HoverCard v-model:open="open" :close-delay="0" :open-delay="0">
    <HoverCardTrigger as-child>
      <div
        class="group relative flex size-12 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl bg-white/[0.08] text-white/60 ring-1 ring-white/10 transition hover:bg-white/[0.11] hover:text-white/80 hover:ring-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        :aria-label="title"
        :title="title"
        role="button"
        tabindex="0"
      >
        <component :is="iconComponent" class="size-5" />
        <button
          type="button"
          class="absolute right-0.5 top-0.5 flex size-4 items-center justify-center rounded-full bg-black/60 text-white/55 opacity-0 transition hover:bg-black/80 hover:text-white group-hover:opacity-100"
          :aria-label="`移除附件 ${label}`"
          @click.stop="emit('remove', attachment.id)"
        >
          <X class="size-2.5" />
        </button>
      </div>
    </HoverCardTrigger>

    <HoverCardContent
      align="start"
      class="w-[min(11rem,calc(100vw-2rem))] overflow-hidden rounded-xl border-0 bg-[#303030] p-0 text-white shadow-[0_18px_46px_rgba(0,0,0,0.42)] ring-1 ring-white/10"
      side="top"
      :side-offset="10"
    >
      <div class="flex aspect-[4/3] items-center justify-center overflow-hidden bg-[#222]">
        <div
          v-if="attachment.kind === 'text'"
          class="ui-scrollbar size-full overflow-y-auto whitespace-pre-wrap break-words p-3 text-xs leading-relaxed text-white/82"
        >
          {{ previewText }}
        </div>
        <img
          v-else-if="attachment.kind === 'image' && hasMedia"
          :alt="label"
          class="size-full object-cover"
          :src="attachment.url"
        >
        <video
          v-else-if="attachment.kind === 'video' && hasMedia"
          ref="videoRef"
          class="size-full object-cover"
          loop
          muted
          playsinline
          preload="metadata"
          :src="attachment.url"
        />
        <component
          :is="iconComponent"
          v-else
          class="size-8 text-white/55"
        />
      </div>

      <div class="flex h-9 items-center px-3">
        <span class="truncate text-xs font-semibold leading-none text-white/88">
          {{ label }}
        </span>
      </div>
    </HoverCardContent>
  </HoverCard>
</template>
