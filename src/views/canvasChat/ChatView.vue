<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useChatStore } from '@/stores/chat'
import type { PromptInputMessage } from '@/components/ai-elements/prompt-input/types'
import type { ChatContextNode } from '@/types/chat'

import ChatHeader from './components/ChatHeader.vue'
import ChatSessionHistory from './components/ChatSessionHistory.vue'
import ChatEmptyState from './components/ChatEmptyState.vue'
import ChatMessageList from './components/ChatMessageList.vue'
import ChatInputArea from './components/ChatInputArea.vue'

const chatStore = useChatStore()
const emit = defineEmits<{  
  (e: 'close'): void
  (e: 'beginCanvasContextPick'): void
}>()
const contextNodes = defineModel<ChatContextNode[]>('contextNodes', {
  default: () => [],
})
const showHistory = ref(false)

const hasMessages = computed(() => chatStore.messages.length > 0)
const inputStatus = computed(() =>
  chatStore.isLoading ? 'streaming' : 'ready',
)

async function handleSubmit(payload: PromptInputMessage) {
  const text = payload.text?.trim()
  const nodes = payload.contextNodes ?? contextNodes.value

  if (!text && payload.files.length === 0 && nodes.length === 0) return
  await chatStore.sendMessage(text, payload.files, nodes)
  contextNodes.value = []
}

function handleSuggestion(text: string) {
  chatStore.sendMessage(text)
}

onMounted(() => {
  void chatStore.loadCatalogs()
  void chatStore.loadConversations()
  const ta = document.querySelector<HTMLTextAreaElement>(
      'textarea[placeholder]',
    )
  ta?.focus()
})
</script>

<template>
  <div class="relative flex h-full min-h-0 flex-col overflow-hidden bg-background text-foreground">
    <ChatHeader
      :session="chatStore.currentSession"
      :disabled="chatStore.isLoading || chatStore.isSessionLoading"
      @open-history="showHistory = true"
      @new-chat="chatStore.createNewSession"
      @rename-title="chatStore.renameSession(chatStore.currentSessionId, $event)"
      @close="emit('close')"
    />
    <ChatSessionHistory
      v-if="showHistory"
      :sessions="chatStore.sessions"
      :current-session-id="chatStore.currentSessionId"
      :disabled="chatStore.isLoading || chatStore.isSessionLoading"
      @select="chatStore.selectSession"
      @delete="chatStore.deleteSession"
      @close="showHistory = false"
    />

    <main class="flex min-h-0 flex-1 flex-col">
      <ChatEmptyState
        v-if="!hasMessages"
        @select="handleSuggestion"
      />

      <ChatMessageList
        v-else
        :messages="chatStore.messages"
      />

      <ChatInputArea
        :status="inputStatus"
        :chat-mode="chatStore.chatMode"
        :selected-skill-id="chatStore.selectedSkillId"
        :selected-expert-id="chatStore.selectedExpertId"
        :selected-skill="chatStore.selectedSkill"
        :selected-expert="chatStore.selectedExpert"
        :skills="chatStore.skills"
        :experts="chatStore.experts"
        :streaming-enabled="chatStore.streamingEnabled"
        :is-catalog-loading="chatStore.isCatalogLoading"
        :disabled="chatStore.isLoading || chatStore.isSessionLoading"
        v-model:context-nodes="contextNodes"
        @update:chat-mode="chatStore.setChatMode"
        @update:selected-skill-id="chatStore.setSelectedSkillId"
        @update:selected-expert-id="chatStore.setSelectedExpertId"
        @update:streaming-enabled="chatStore.setStreamingMode"
        @begin-canvas-context-pick="emit('beginCanvasContextPick')"
        @submit="handleSubmit"
      />
    </main>
  </div>
</template>
