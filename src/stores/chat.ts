import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { v4 as uuidv4 } from 'uuid'

import { chatApi, type ChatStreamEvent, type SendAttachmentPayload, type SendContextNodePayload } from '@/api/chat'
import type {
  ChatAttachment,
  ChatAttachmentType,
  ChatCheckerResult,
  ChatContextNode,
  ChatExpert,
  ChatExpertStep,
  ChatMessage,
  ChatMode,
  ChatPendingAttachment,
  ChatRunStep,
  ChatSession,
  ChatSessionSettings,
  ChatSkill,
} from '@/types/chat'
import { DEFAULT_CHAT_MODE } from '@/types/chat'

const DRAFT_SESSION_PREFIX = 'draft:'
const SESSION_SETTINGS_STORAGE_KEY = 'chat_session_settings_v2'
const STREAMING_ENABLED_STORAGE_KEY = 'chat_streaming_enabled_v1'

function createDraftSession(
  mode: ChatMode = DEFAULT_CHAT_MODE,
  skillId = '',
  expertId = '',
): ChatSession {
  const now = Date.now()
  return {
    id: `${DRAFT_SESSION_PREFIX}${uuidv4()}`,
    title: '新会话',
    messages: [],
    createdAt: now,
    updatedAt: now,
    status: 'idle',
    messageCount: 0,
    lastMessagePreview: '',
    lastMessageRole: null,
    mode,
    skillId,
    expertId,
    isDraft: true,
  }
}

function isDraftSession(session: ChatSession) {
  return session.isDraft || session.id.startsWith(DRAFT_SESSION_PREFIX)
}

function sessionTitleFromMessage(
  text: string,
  attachments: ChatPendingAttachment[] | ChatAttachment[],
  contextNodes: ChatContextNode[] = [],
) {
  const trimmed = text.trim()
  if (trimmed) return trimmed.slice(0, 24)
  if (attachments.length) return attachments[0]?.filename || '附件会话'
  if (contextNodes.length) return contextNodes[0]?.title || '画布引用会话'
  return '新会话'
}

function loadSessionSettings(): Record<string, ChatSessionSettings> {
  try {
    const raw = localStorage.getItem(SESSION_SETTINGS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object'
      ? parsed as Record<string, ChatSessionSettings>
      : {}
  } catch {
    return {}
  }
}

function saveSessionSettings(settings: Record<string, ChatSessionSettings>) {
  localStorage.setItem(SESSION_SETTINGS_STORAGE_KEY, JSON.stringify(settings))
}

function loadStreamingEnabled() {
  try {
    const raw = localStorage.getItem(STREAMING_ENABLED_STORAGE_KEY)
    if (raw == null) return true
    return raw !== 'false'
  } catch {
    return true
  }
}

function saveStreamingEnabled(value: boolean) {
  localStorage.setItem(STREAMING_ENABLED_STORAGE_KEY, String(value))
}

function attachmentRequestPayload(attachment: ChatAttachment): SendAttachmentPayload {
  if (!attachment.fileId) {
    throw new Error(`${attachment.filename || '附件'} 上传结果缺少 file_id`)
  }

  return {
    file_id: attachment.fileId,
    type: attachment.type,
  }
}

function contextNodeRequestPayload(node: ChatContextNode): SendContextNodePayload {
  const payload: SendContextNodePayload = {
    id: node.id,
  }

  if (node.src) {
    payload.src = node.src
  }
  if (node.kind === 'text' && node.text) {
    payload.text = node.text
  }

  return payload
}

function inferAttachmentType(mediaType: string): ChatAttachmentType {
  if (mediaType.startsWith('image/')) return 'image'
  if (mediaType.startsWith('video/')) return 'video'
  if (mediaType.startsWith('audio/')) return 'audio'
  return 'file'
}

function messagePreview(message?: ChatMessage) {
  if (!message) return ''
  const text = message.content.trim()
  if (text) return text
  if (message.attachments?.length) {
    return message.attachments[0]?.filename || `附件 ${message.attachments.length}`
  }
  if (message.contextNodes?.length) {
    return message.contextNodes[0]?.title || `画布引用 ${message.contextNodes.length}`
  }
  return ''
}

function rebuildMessageBlocks(message: ChatMessage) {
  const blocks = []

  if (message.role === 'assistant' && message.reasoningContent) {
    blocks.push({
      type: 'thinking' as const,
      text: message.reasoningContent,
      display: message.thinkingDisplay,
    })
  }

  if (message.role === 'user') {
    for (const attachment of message.attachments || []) {
      if (attachment.type === 'image' || attachment.type === 'video') {
        blocks.push({
          type: attachment.type,
          attachment,
        })
      }
    }
    if (message.content) {
      blocks.push({
        type: 'text' as const,
        text: message.content,
      })
    }
  } else {
    if (message.content) {
      blocks.push({
        type: 'text' as const,
        text: message.content,
      })
    }
    for (const attachment of message.attachments || []) {
      if (attachment.type === 'image' || attachment.type === 'video') {
        blocks.push({
          type: attachment.type,
          attachment,
        })
      }
    }
  }

  message.blocks = blocks
}

async function resolveMessageAttachmentUrls(messages: ChatMessage[]) {
  await Promise.all(
    messages.flatMap(message =>
      (message.attachments || []).map(async (attachment) => {
        if (!attachment.fileId || attachment.url) return
        attachment.url = await chatApi.getFileUrl(attachment.fileId).catch(() => '')
      }),
    ),
  )
  messages.forEach(rebuildMessageBlocks)
}

function createUserMessage(
  messageText: string,
  attachments: ChatAttachment[],
  contextNodes: ChatContextNode[] = [],
): ChatMessage {
  const message: ChatMessage = {
    role: 'user',
    content: messageText,
    attachments,
    contextNodes,
    blocks: [],
  }
  rebuildMessageBlocks(message)
  return message
}

function createAssistantMessage(streaming = false): ChatMessage {
  return {
    role: 'assistant',
    content: '',
    attachments: [],
    blocks: [],
    reasoningContent: '',
    thinkingMode: false,
    toolEvents: [],
    isStreaming: streaming,
    runSteps: [],
    expertSteps: [],
  }
}

function formatJson(value: unknown) {
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function normalizeExpertStep(value: unknown): ChatExpertStep {
  if (typeof value === 'string') {
    return { summary: value }
  }

  if (value && typeof value === 'object') {
    const candidate = value as Record<string, unknown>
    const summary = [
      candidate.title,
      candidate.name,
      candidate.step,
      candidate.message,
      candidate.description,
      candidate.type,
    ].find(item => typeof item === 'string')

    return {
      summary: typeof summary === 'string' ? summary : 'Expert 步骤',
      detail: formatJson(value),
    }
  }

  return {
    summary: 'Expert 步骤',
    detail: String(value),
  }
}

function errorMessageFromEvent(data: Record<string, unknown>) {
  const error = data.error
  if (error && typeof error === 'object' && typeof (error as Record<string, unknown>).message === 'string') {
    return (error as Record<string, unknown>).message as string
  }
  if (typeof data.message === 'string') return data.message
  if (typeof data.value === 'string') return data.value
  return '模型接口异常'
}

function upsertRunStep(steps: ChatRunStep[], next: ChatRunStep) {
  const target = steps.find(step => step.id === next.id)
  if (target) {
    target.name = next.name
    target.status = next.status
    target.durationMs = next.durationMs
    return
  }
  steps.push(next)
}

export const useChatStore = defineStore('chat', () => {
  const sessionSettings = ref<Record<string, ChatSessionSettings>>(loadSessionSettings())
  const initialDraft = createDraftSession()
  const sessions = ref<ChatSession[]>([initialDraft])
  const currentSessionId = ref(initialDraft.id)
  const isLoading = ref(false)
  const isSessionLoading = ref(false)
  const isCatalogLoading = ref(false)
  const hasLoadedConversations = ref(false)
  const hasLoadedCatalogs = ref(false)
  const chatMode = ref<ChatMode>(initialDraft.mode)
  const selectedSkillId = ref(initialDraft.skillId || '')
  const selectedExpertId = ref(initialDraft.expertId || '')
  const streamingEnabled = ref(loadStreamingEnabled())
  const skills = ref<ChatSkill[]>([])
  const experts = ref<ChatExpert[]>([])
  let pendingConversationPromise: Promise<ChatSession> | null = null
  let streamStatePoller: ReturnType<typeof setInterval> | null = null
  let streamStatePollSessionId: string | null = null

  const currentSession = computed(() =>
    sessions.value.find(session => session.id === currentSessionId.value),
  )
  const messages = computed(() => currentSession.value?.messages ?? [])
  const selectedSkill = computed(() =>
    skills.value.find(skill => skill.skillId === selectedSkillId.value),
  )
  const selectedExpert = computed(() =>
    experts.value.find(expert => expert.id === selectedExpertId.value),
  )

  function persistSessionSetting(session: ChatSession) {
    if (isDraftSession(session)) return

    sessionSettings.value = {
      ...sessionSettings.value,
      [session.id]: {
        mode: session.mode,
        skillId: session.skillId,
        expertId: session.expertId,
      },
    }
    saveSessionSettings(sessionSettings.value)
  }

  function removeSessionSetting(sessionId: string) {
    if (!(sessionId in sessionSettings.value)) return
    const next = { ...sessionSettings.value }
    delete next[sessionId]
    sessionSettings.value = next
    saveSessionSettings(next)
  }

  function ensureModeSelection(mode: ChatMode) {
    if (mode === 'skill' && !selectedSkillId.value && skills.value.length > 0) {
      selectedSkillId.value = skills.value[0]!.skillId
    }
    if (mode === 'expert' && !selectedExpertId.value && experts.value.length > 0) {
      selectedExpertId.value = experts.value[0]!.id
    }
  }

  function syncControlsFromSession(session: ChatSession) {
    chatMode.value = session.mode
    selectedSkillId.value = session.skillId || ''
    selectedExpertId.value = session.expertId || ''
    ensureModeSelection(session.mode)
  }

  function applyControlSelectionToSession(session: ChatSession) {
    session.mode = chatMode.value
    session.skillId = selectedSkillId.value || undefined
    session.expertId = selectedExpertId.value || undefined
  }

  function touchSession(session: ChatSession, updateTime = true) {
    if (updateTime) {
      session.updatedAt = Date.now()
    }
    session.messageCount = session.messages.length
    const last = session.messages.at(-1)
    session.lastMessagePreview = messagePreview(last)
    session.lastMessageRole = last?.role || null
  }

  function applyConversationMeta(target: ChatSession, source: ChatSession) {
    target.id = source.id
    target.title = source.title
    target.createdAt = source.createdAt
    target.updatedAt = source.updatedAt
    target.status = source.status
    target.messageCount = source.messageCount
    target.lastMessagePreview = source.lastMessagePreview
    target.lastMessageRole = source.lastMessageRole
    target.mode = source.mode
    target.skillId = source.skillId
    target.expertId = source.expertId
    target.isDraft = source.isDraft
  }

  function insertDraftSession(mode = chatMode.value, skillId = selectedSkillId.value, expertId = selectedExpertId.value) {
    const draft = createDraftSession(mode, skillId, expertId)
    sessions.value = [
      draft,
      ...sessions.value.filter(session => !(isDraftSession(session) && session.messages.length === 0)),
    ]
    currentSessionId.value = draft.id
    syncControlsFromSession(draft)
    isLoading.value = false
    stopStreamStatePolling()
    return draft
  }

  function stopStreamStatePolling() {
    if (streamStatePoller) {
      clearInterval(streamStatePoller)
      streamStatePoller = null
    }
    streamStatePollSessionId = null
  }

  function upsertStreamingAssistant(session: ChatSession) {
    const last = session.messages.at(-1)
    if (last?.role === 'assistant') {
      return last
    }

    const assistantMessage = createAssistantMessage(true)
    session.messages.push(assistantMessage)
    return assistantMessage
  }

  function applyStreamStateToSession(session: ChatSession, status: string, partialReply: string) {
    session.status = status

    if (status === 'streaming') {
      const assistantMessage = upsertStreamingAssistant(session)
      assistantMessage.isStreaming = true
      assistantMessage.content = partialReply || assistantMessage.content
      rebuildMessageBlocks(assistantMessage)
      touchSession(session, false)
      return
    }

    const last = session.messages.at(-1)
    if (last?.role === 'assistant') {
      if (partialReply) {
        last.content = partialReply
        rebuildMessageBlocks(last)
      }
      last.isStreaming = false
    }

    touchSession(session, false)
  }

  async function syncStreamState(session: ChatSession, startPolling = false) {
    if (isDraftSession(session)) return

    try {
      const state = await chatApi.getStreamState(session.id)
      applyStreamStateToSession(session, state.status, state.partialReply)

      if (startPolling && state.status === 'streaming') {
        startStreamStatePolling(session.id)
      } else if (state.status !== 'streaming' && streamStatePollSessionId === session.id) {
        stopStreamStatePolling()
      }
    } catch (error) {
      console.error('同步流状态失败:', error)
    }
  }

  function startStreamStatePolling(sessionId: string) {
    if (streamStatePollSessionId === sessionId && streamStatePoller) return

    stopStreamStatePolling()
    streamStatePollSessionId = sessionId
    streamStatePoller = setInterval(() => {
      const session = sessions.value.find(item => item.id === sessionId)
      if (!session || currentSessionId.value !== sessionId || isLoading.value) {
        stopStreamStatePolling()
        return
      }
      void syncStreamState(session)
    }, 2500)
  }

  async function loadCatalogs(force = false) {
    if (hasLoadedCatalogs.value && !force) return

    isCatalogLoading.value = true
    try {
      const [skillList, expertList] = await Promise.all([
        chatApi.listSkills(),
        chatApi.listExperts(),
      ])
      skills.value = skillList
      experts.value = expertList
      hasLoadedCatalogs.value = true
      ensureModeSelection(chatMode.value)
    } catch (error) {
      console.error('加载 Skill / Expert 列表失败:', error)
    } finally {
      isCatalogLoading.value = false
    }
  }

  async function loadConversations(force = false) {
    if (hasLoadedConversations.value && !force) return

    isSessionLoading.value = true
    try {
      await loadCatalogs().catch(() => undefined)
      const conversations = await chatApi.listConversations(sessionSettings.value)
      const draft = sessions.value.find(session =>
        isDraftSession(session) && session.messages.length === 0,
      ) || createDraftSession(chatMode.value, selectedSkillId.value, selectedExpertId.value)

      sessions.value = [draft, ...conversations]
      currentSessionId.value = draft.id
      syncControlsFromSession(draft)
      hasLoadedConversations.value = true
    } catch (error) {
      console.error('加载会话列表失败:', error)
      if (sessions.value.length === 0) {
        insertDraftSession()
      }
    } finally {
      isSessionLoading.value = false
    }
  }

  function createNewSession() {
    if (isLoading.value) return
    insertDraftSession()
  }

  async function loadAllMessages(conversationId: string) {
    const allMessages: ChatMessage[] = []
    let page = 1

    while (true) {
      const response = await chatApi.getMessages(conversationId, page, 200)
      allMessages.push(...response.messages)

      if (!response.pagination?.has_next) {
        break
      }
      page += 1
    }

    const deduped = new Map<string, ChatMessage>()
    for (const message of allMessages) {
      deduped.set(message.id || `${message.role}-${message.seq}-${message.createdAt}`, message)
    }

    const result = Array.from(deduped.values()).sort((a, b) => (a.seq || 0) - (b.seq || 0))
    await resolveMessageAttachmentUrls(result)
    return result
  }

  async function selectSession(id: string) {
    if (isLoading.value) return

    const session = sessions.value.find(item => item.id === id)
    if (!session) return

    stopStreamStatePolling()
    currentSessionId.value = id
    syncControlsFromSession(session)

    if (isDraftSession(session)) return

    isSessionLoading.value = true
    try {
      const [detail, loadedMessages] = await Promise.all([
        chatApi.getConversation(id, sessionSettings.value[id]),
        loadAllMessages(id),
      ])

      applyConversationMeta(session, {
        ...detail,
        messages: session.messages,
      })
      session.messages = loadedMessages
      touchSession(session, false)
      await syncStreamState(session, true)
    } catch (error) {
      session.messages = [{
        role: 'assistant',
        content: `请求失败：${error instanceof Error ? error.message : String(error)}`,
        attachments: [],
        blocks: [{ type: 'text', text: `请求失败：${error instanceof Error ? error.message : String(error)}` }],
      }]
    } finally {
      isSessionLoading.value = false
    }
  }

  async function renameSession(id: string, title: string) {
    const session = sessions.value.find(item => item.id === id)
    const nextTitle = title.trim()
    if (!session || !nextTitle) return

    session.title = nextTitle
    touchSession(session, false)

    if (isDraftSession(session)) return

    const updated = await chatApi.updateConversationTitle(id, nextTitle)
    applyConversationMeta(session, {
      ...updated,
      messages: session.messages,
    })
  }

  async function deleteSession(id: string) {
    if (isLoading.value) return

    const session = sessions.value.find(item => item.id === id)
    if (!session) return

    try {
      if (!isDraftSession(session)) {
        await chatApi.deleteConversation(id)
        removeSessionSetting(id)
      }

      if (streamStatePollSessionId === id) {
        stopStreamStatePolling()
      }

      sessions.value = sessions.value.filter(item => item.id !== id)
      if (sessions.value.length === 0) {
        insertDraftSession()
        return
      }

      if (currentSessionId.value === id) {
        const next = sessions.value[0]!
        currentSessionId.value = next.id
        syncControlsFromSession(next)
        if (!isDraftSession(next)) {
          await selectSession(next.id)
        }
      }
    } catch (error) {
      console.error('删除会话失败:', error)
    }
  }

  async function ensureBackendConversation(session: ChatSession, title = session.title) {
    if (!isDraftSession(session)) return session

    const mode = session.mode
    const skillId = session.skillId
    const expertId = session.expertId
    const created = await chatApi.createConversation(title || '新会话')
    const oldId = session.id

    Object.assign(session, {
      ...created,
      id: created.id,
      messages: session.messages,
      mode,
      skillId,
      expertId,
      isDraft: false,
    })

    currentSessionId.value = session.id
    sessions.value = sessions.value.filter(item => item.id !== oldId || item === session)
    persistSessionSetting(session)
    return session
  }

  async function cleanupEmptyCreatedConversation(
    conversationId: string | null,
    mode: ChatMode,
    skillId: string,
    expertId: string,
  ) {
    if (conversationId) {
      await chatApi.deleteConversation(conversationId).catch(() => undefined)
      removeSessionSetting(conversationId)
      sessions.value = sessions.value.filter(session => session.id !== conversationId)
    }

    insertDraftSession(mode, skillId, expertId)
  }

  async function ensureCurrentBackendConversation(title?: string) {
    if (!currentSession.value) insertDraftSession()

    const session = currentSession.value!
    applyControlSelectionToSession(session)

    if (!isDraftSession(session)) return session

    if (!pendingConversationPromise) {
      pendingConversationPromise = ensureBackendConversation(session, title)
        .finally(() => {
          pendingConversationPromise = null
        })
    }

    return await pendingConversationPromise
  }

  async function uploadInputAttachment(attachment: ChatPendingAttachment): Promise<ChatAttachment> {
    if (attachment.fileId) {
      return {
        type: attachment.type !== 'file'
          ? attachment.type
          : inferAttachmentType(attachment.mediaType),
        fileId: attachment.fileId,
        mediaType: attachment.mediaType,
        filename: attachment.filename,
        url: attachment.url,
      }
    }

    if (!attachment.file) {
      throw new Error(`${attachment.filename || '附件'} 缺少可上传的文件数据`)
    }

    const session = await ensureCurrentBackendConversation()
    const uploaded = await chatApi.uploadFile(attachment.file, session.id)

    if (!uploaded.url && uploaded.fileId) {
      uploaded.url = await chatApi.getFileUrl(uploaded.fileId).catch(() => attachment.url)
    }

    return uploaded
  }

  function uploadedAttachmentsFromInput(attachments: ChatPendingAttachment[]): ChatAttachment[] {
    return attachments.map((attachment) => {
      if (attachment.uploadStatus === 'uploading' || attachment.uploadStatus === 'pending') {
        throw new Error(`${attachment.filename || '附件'} 仍在上传中，请稍后再发送`)
      }

      if (attachment.uploadStatus === 'error') {
        throw new Error(`${attachment.filename || '附件'} 上传失败，请移除后重新选择`)
      }

      if (!attachment.fileId) {
        throw new Error(`${attachment.filename || '附件'} 尚未上传完成，请稍后再发送`)
      }

      return {
        type: attachment.type !== 'file'
          ? attachment.type
          : inferAttachmentType(attachment.mediaType),
        fileId: attachment.fileId,
        mediaType: attachment.mediaType,
        filename: attachment.filename,
        url: attachment.url,
      }
    })
  }

  async function updateTitleAfterFirstMessage(session: ChatSession, title: string) {
    session.title = title
    touchSession(session, false)
    if (isDraftSession(session)) return

    try {
      const updated = await chatApi.updateConversationTitle(session.id, title)
      applyConversationMeta(session, {
        ...updated,
        messages: session.messages,
      })
    } catch (error) {
      console.error('更新会话标题失败:', error)
    }
  }

  function applyCheckerResult(message: ChatMessage, checkerResult: ChatCheckerResult | undefined) {
    if (!checkerResult) return
    message.checkerResult = checkerResult
  }

  function handleStreamEvent(
    event: ChatStreamEvent,
    userMessage: ChatMessage,
    assistantMessage: ChatMessage,
  ) {
    const data = event.data
    const type = data.type as string | undefined

    switch (type) {
      case 'RUN_STARTED': {
        if (typeof data.runId === 'string') {
          assistantMessage.runId = data.runId
        }
        const meta = data.metadata as Record<string, unknown> | undefined
        if (typeof meta?.user_message_id === 'string') {
          userMessage.id = meta.user_message_id
        }
        break
      }

      case 'THINKING_START': {
        assistantMessage.thinkingMode = true
        break
      }

      case 'THINKING_TEXT_MESSAGE_CONTENT': {
        assistantMessage.thinkingMode = true
        assistantMessage.reasoningContent = (assistantMessage.reasoningContent ?? '') + ((data.delta as string) ?? '')
        rebuildMessageBlocks(assistantMessage)
        break
      }

      case 'THINKING_END': {
        break
      }

      case 'TEXT_MESSAGE_START': {
        if (typeof data.messageId === 'string') {
          assistantMessage.id = data.messageId
        }
        break
      }

      case 'TEXT_MESSAGE_CONTENT': {
        assistantMessage.content += (data.delta as string) ?? ''
        if (typeof data.messageId === 'string') {
          assistantMessage.id = data.messageId
        }
        rebuildMessageBlocks(assistantMessage)
        break
      }

      case 'TEXT_MESSAGE_END': {
        rebuildMessageBlocks(assistantMessage)
        break
      }

      case 'STEP_STARTED': {
        const stepId = typeof data.stepId === 'string' ? data.stepId : uuidv4()
        const name = typeof data.name === 'string' ? data.name : '处理中'
        upsertRunStep(assistantMessage.runSteps || (assistantMessage.runSteps = []), {
          id: stepId,
          name,
          status: 'running',
        })
        break
      }

      case 'STEP_FINISHED': {
        const stepId = typeof data.stepId === 'string' ? data.stepId : uuidv4()
        const metadata = data.metadata as Record<string, unknown> | undefined
        upsertRunStep(assistantMessage.runSteps || (assistantMessage.runSteps = []), {
          id: stepId,
          name: typeof data.name === 'string'
            ? data.name
            : assistantMessage.runSteps?.find(step => step.id === stepId)?.name || '处理中',
          status: 'done',
          durationMs: typeof metadata?.durationMs === 'number' ? metadata.durationMs : undefined,
        })
        break
      }

      case 'CUSTOM': {
        const name = typeof data.name === 'string' ? data.name : ''
        const value = data.value

        if (name === 'final_result' && value && typeof value === 'object') {
          const finalMarkdown = (value as Record<string, unknown>).final_markdown
          if (typeof finalMarkdown === 'string' && finalMarkdown.trim()) {
            assistantMessage.content = finalMarkdown
            rebuildMessageBlocks(assistantMessage)
          }
        } else if (name === 'CheckerResult') {
          applyCheckerResult(assistantMessage, chatApi.mapCheckerResult(value))
        } else if (name === 'ExpertStep') {
          const expertSteps = assistantMessage.expertSteps || (assistantMessage.expertSteps = [])
          expertSteps.push(normalizeExpertStep(value))
        }
        break
      }

      case 'RUN_FINISHED': {
        if (typeof data.assistant_message_id === 'string') {
          assistantMessage.id = data.assistant_message_id
        }
        assistantMessage.isStreaming = false
        break
      }

      case 'RUN_ERROR': {
        assistantMessage.content = `请求失败：${errorMessageFromEvent(data)}`
        assistantMessage.isStreaming = false
        rebuildMessageBlocks(assistantMessage)
        break
      }

      case 'RUN_CANCELLED': {
        assistantMessage.isStreaming = false
        if (!assistantMessage.content) {
          assistantMessage.content = '任务已取消'
          rebuildMessageBlocks(assistantMessage)
        }
        break
      }

      default: {
        if (event.event === 'error') {
          assistantMessage.content = `请求失败：${errorMessageFromEvent(data)}`
          assistantMessage.isStreaming = false
          rebuildMessageBlocks(assistantMessage)
        }
        break
      }
    }
  }

  async function sendMessage(
    text: string,
    attachments: ChatPendingAttachment[] = [],
    contextNodes: ChatContextNode[] = [],
  ) {
    const messageText = text.trim()
    if (
      (!messageText && attachments.length === 0 && contextNodes.length === 0)
      || isLoading.value
      || isSessionLoading.value
    ) return
    if (!currentSession.value) insertDraftSession()

    ensureModeSelection(chatMode.value)
    if (chatMode.value === 'skill' && !selectedSkillId.value) {
      throw new Error('请选择一个 Skill')
    }
    if (chatMode.value === 'expert' && !selectedExpertId.value) {
      throw new Error('请选择一个 Expert')
    }

    const mode = chatMode.value
    const skillId = selectedSkillId.value
    const expertId = selectedExpertId.value
    let session = currentSession.value!
    applyControlSelectionToSession(session)
    const isFirstMessage = session.messages.length === 0
    const title = isFirstMessage ? sessionTitleFromMessage(messageText, attachments, contextNodes) : session.title
    let createdConversationId: string | null = null
    let userMessage: ChatMessage | null = null
    let assistantMessage: ChatMessage | null = null

    isLoading.value = true
    stopStreamStatePolling()

    try {
      const wasDraft = isDraftSession(session)
      session = await ensureCurrentBackendConversation(title)
      if (wasDraft) createdConversationId = session.id

      const uploadedAttachments = uploadedAttachmentsFromInput(attachments)
      const requestAttachments = uploadedAttachments.map(attachmentRequestPayload)
      const requestContextNodes = contextNodes.map(contextNodeRequestPayload)

      userMessage = createUserMessage(messageText, uploadedAttachments, contextNodes)
      assistantMessage = createAssistantMessage(true)

      session.messages.push(userMessage, assistantMessage)
      userMessage = session.messages[session.messages.length - 2]!
      assistantMessage = session.messages[session.messages.length - 1]!
      session.status = 'streaming'
      touchSession(session)

      if (isFirstMessage) {
        await updateTitleAfterFirstMessage(session, title)
      }

      if (mode === 'chat' && !streamingEnabled.value) {
        const reply = await chatApi.sendMessage({
          conversationId: session.id,
          message: messageText,
          attachments: requestAttachments,
          contextNodes: requestContextNodes,
        })
        if (reply.userMessageId) {
          userMessage.id = reply.userMessageId
        }
        Object.assign(assistantMessage, reply.assistantMessage, {
          isStreaming: false,
        })
        rebuildMessageBlocks(assistantMessage)
      } else {
        await chatApi.streamMessage({
          conversationId: session.id,
          mode,
          message: messageText,
          attachments: requestAttachments,
          contextNodes: requestContextNodes,
          skillId,
          expertId,
          onEvent: event => handleStreamEvent(
            event,
            userMessage!,
            assistantMessage!,
          ),
        })
      }

      session.status = 'done'
      touchSession(session)
    } catch (error) {
      if (!userMessage && createdConversationId) {
        await cleanupEmptyCreatedConversation(createdConversationId, mode, skillId, expertId)
        throw error
      }

      if (assistantMessage) {
        assistantMessage.content = `请求失败：${error instanceof Error ? error.message : String(error)}`
        assistantMessage.isStreaming = false
        rebuildMessageBlocks(assistantMessage)
      } else {
        throw error
      }
      session.status = 'error'
    } finally {
      if (assistantMessage) {
        assistantMessage.isStreaming = false
      }
      isLoading.value = false
      touchSession(session)
    }
  }

  function clearMessages() {
    if (!currentSession.value || isLoading.value) return
    insertDraftSession(currentSession.value.mode, currentSession.value.skillId || '', currentSession.value.expertId || '')
  }

  function setChatMode(mode: ChatMode) {
    if (isLoading.value || chatMode.value === mode) return

    ensureModeSelection(mode)
    const session = currentSession.value
    if (session && session.messages.length > 0) {
      insertDraftSession(mode, selectedSkillId.value, selectedExpertId.value)
      return
    }

    chatMode.value = mode
    if (session) {
      session.mode = mode
      session.skillId = selectedSkillId.value || undefined
      session.expertId = selectedExpertId.value || undefined
      if (!isDraftSession(session)) persistSessionSetting(session)
    }
  }

  function setSelectedSkillId(skillId: string) {
    selectedSkillId.value = skillId
    const session = currentSession.value
    if (!session) return

    session.skillId = skillId || undefined
    if (!isDraftSession(session)) persistSessionSetting(session)
  }

  function setSelectedExpertId(expertId: string) {
    selectedExpertId.value = expertId
    const session = currentSession.value
    if (!session) return

    session.expertId = expertId || undefined
    if (!isDraftSession(session)) persistSessionSetting(session)
  }

  function setStreamingMode(enabled: boolean) {
    streamingEnabled.value = enabled
    saveStreamingEnabled(enabled)
  }

  return {
    sessions,
    currentSessionId,
    currentSession,
    messages,
    isLoading,
    isSessionLoading,
    isCatalogLoading,
    chatMode,
    selectedSkillId,
    selectedExpertId,
    selectedSkill,
    selectedExpert,
    streamingEnabled,
    skills,
    experts,
    loadCatalogs,
    loadConversations,
    sendMessage,
    uploadInputAttachment,
    clearMessages,
    createNewSession,
    selectSession,
    renameSession,
    deleteSession,
    setChatMode,
    setSelectedSkillId,
    setSelectedExpertId,
    setStreamingMode,
  }
})
