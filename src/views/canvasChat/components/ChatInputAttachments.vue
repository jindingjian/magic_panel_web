<script setup lang="ts">
import { PromptInputHeader, usePromptInput } from '@/components/ai-elements/prompt-input'
import { useChatStore } from '@/stores/chat'
import { computed, watch } from 'vue'
import ChatAttachmentTile from './ChatAttachmentTile.vue'

const emit = defineEmits<{
  (e: 'update:uploadBlocked', value: boolean): void
  (e: 'uploadError', message: string): void
}>()

const chatStore = useChatStore()
const { files, removeFile, updateFile } = usePromptInput()
const uploadingIds = new Set<string>()

const hasUploadBlocked = computed(() =>
  files.value.some(file =>
    file.uploadStatus === 'pending'
    || file.uploadStatus === 'uploading'
    || file.uploadStatus === 'error',
  ),
)

function formatUploadError(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

async function uploadFile(fileId: string) {
  const file = files.value.find(item => item.id === fileId)
  if (!file || !file.file || file.fileId) return

  updateFile(file.id, {
    uploadStatus: 'uploading',
    uploadError: undefined,
  })

  try {
    const uploaded = await chatStore.uploadInputAttachment(file)
    updateFile(file.id, {
      type: uploaded.type,
      fileId: uploaded.fileId,
      mediaType: uploaded.mediaType,
      filename: uploaded.filename,
      url: uploaded.url,
      uploadStatus: 'uploaded',
      uploadError: undefined,
    })
  } catch (error) {
    const message = formatUploadError(error)
    updateFile(file.id, {
      uploadStatus: 'error',
      uploadError: message,
    })
    emit('uploadError', `${file.filename || '附件'} 上传失败：${message}`)
  } finally {
    uploadingIds.delete(fileId)
  }
}

watch(
  files,
  (items) => {
    for (const file of items) {
      if (file.fileId || !file.file || uploadingIds.has(file.id)) continue
      if (file.uploadStatus && file.uploadStatus !== 'pending') continue

      uploadingIds.add(file.id)
      void uploadFile(file.id)
    }
  },
  { immediate: true },
)

watch(
  hasUploadBlocked,
  value => emit('update:uploadBlocked', value),
  { immediate: true },
)
</script>

<template>
  <PromptInputHeader
    v-if="files.length"
    class="overflow-visible border-b border-white/10 px-3 pb-2 pt-3"
  >
    <div class="flex w-full flex-wrap items-center gap-2 pb-0.5">
      <ChatAttachmentTile
        v-for="file in files"
        :key="file.id"
        :file="file"
        @remove="removeFile(file.id)"
      />
    </div>
  </PromptInputHeader>
</template>
