import type {
  ChatAttachment,
  ChatAttachmentType,
  ChatCheckerResult,
  ChatContentBlock,
  ChatContextNode,
  ChatContextNodeKind,
  ChatExpert,
  ChatMessage,
  ChatMode,
  ChatSession,
  ChatSessionSettings,
  ChatSkill,
  ChatStreamState,
} from '@/types/chat'
import { DEFAULT_CHAT_MODE } from '@/types/chat'

type ConversationStatus = 'idle' | 'streaming' | 'done' | 'error' | 'active' | string

interface ConversationResponse {
  conversation_id: string
  title: string
  status: ConversationStatus
  created_at?: string
  updated_at?: string
  message_count?: number
  last_message_preview?: string
  last_message_role?: ChatMessage['role'] | null
}

interface ConversationListEnvelope {
  conversations: ConversationResponse[]
}

interface MessageContentSource {
  url?: string
  media_type?: string
  mime_type?: string
  file_id?: string
  filename?: string
}

interface MessageContentBlockResponse {
  type: string
  text?: string
  thinking?: string
  display?: string
  source?: MessageContentSource
  url?: string
  media_type?: string
  mime_type?: string
  file_id?: string
  filename?: string
}

interface MessageResponse {
  id: string
  role: ChatMessage['role']
  content: string | MessageContentBlockResponse[]
  attachments?: Array<Record<string, unknown>>
  context_nodes?: Array<Record<string, unknown>>
  seq: number
  created_at: string
}

interface MessagePaginationResponse {
  page: number
  page_size: number
  total: number
  total_pages: number
  has_next: boolean
  has_prev: boolean
}

interface MessageListResponse {
  conversation_id: string
  protocol?: string
  message_format?: string
  messages: MessageResponse[]
  pagination?: MessagePaginationResponse
}

interface FileUploadResponse {
  file_id: string
  filename: string
  content_type: string
  type?: ChatAttachmentType | string
  url: string
}

interface FileUrlResponse {
  file_id: string
  url: string
}

interface SendMessageResponse {
  conversation_id: string
  reply?: string
  content?: MessageContentBlockResponse[]
  user_message_id?: string
  assistant_message_id?: string
}

interface StreamStateResponse {
  conversation_id: string
  status: ChatStreamState['status']
  partial_reply: string
}

interface SkillResponse {
  skill_id: string
  name: string
  description: string
  visibility?: string
  role?: string
  requires?: string[]
}

interface ExpertResponse {
  id: string
  name: string
  description: string
  source?: string
  manual_entry?: boolean
  available_skills?: string[]
  skill_count?: number
}

export interface SendAttachmentPayload {
  file_id: string
  type: ChatAttachmentType
}

export interface SendContextNodePayload {
  id: string
  src?: string
  text?: string
}

export interface ChatStreamEvent {
  event: string
  data: Record<string, unknown>
}

export interface ChatMessagePage {
  messages: ChatMessage[]
  pagination?: MessagePaginationResponse
}

export interface NonStreamReply {
  conversationId: string
  userMessageId?: string
  assistantMessage: ChatMessage
}

const API_BASE_URL = import.meta.env.VITE_CHAT_API_BASE_URL || '/chat-api'

function apiUrl(path: string) {
  return `${API_BASE_URL.replace(/\/$/, '')}${path}`
}

function authHeaders(): Record<string, string> {
  const token = localStorage.getItem('access_token')
  return token ? { Authorization: `Bearer ${token}` } : {}
}

async function parseJsonResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const text = await response.text().catch(() => '')
    let message = ''
    try {
      const body = JSON.parse(text) as { message?: string, error?: { message?: string } }
      message = body.error?.message || body.message || ''
    } catch {
      // Fall through to raw text below.
    }
    throw new Error(message || text || `HTTP ${response.status}`)
  }

  return await response.json() as T
}

async function jsonRequest<T>(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  headers.set('Content-Type', 'application/json')
  for (const [key, value] of Object.entries(authHeaders())) {
    headers.set(key, value)
  }

  const response = await fetch(apiUrl(path), {
    ...init,
    headers,
  })
  return await parseJsonResponse<T>(response)
}

function toTimestamp(value?: string) {
  if (!value) return Date.now()
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? timestamp : Date.now()
}

function normalizeAttachmentType(type: unknown, mediaType?: string): ChatAttachmentType {
  if (type === 'image' || type === 'video' || type === 'audio' || type === 'file') return type
  if (mediaType?.startsWith('image/')) return 'image'
  if (mediaType?.startsWith('video/')) return 'video'
  if (mediaType?.startsWith('audio/')) return 'audio'
  return 'file'
}

function fallbackMediaType(type: ChatAttachmentType) {
  if (type === 'image') return 'image/*'
  if (type === 'video') return 'video/*'
  if (type === 'audio') return 'audio/*'
  return 'application/octet-stream'
}

function mapAttachment(value: Record<string, unknown>): ChatAttachment {
  const fileId = typeof value.file_id === 'string' ? value.file_id : undefined
  const contentType = typeof value.content_type === 'string'
    ? value.content_type
    : typeof value.mediaType === 'string'
      ? value.mediaType
      : undefined
  const type = normalizeAttachmentType(value.type, contentType)

  return {
    type,
    fileId,
    mediaType: contentType || fallbackMediaType(type),
    filename: typeof value.filename === 'string' ? value.filename : undefined,
    url: typeof value.url === 'string' ? value.url : '',
  }
}

function mapUploadToAttachment(value: FileUploadResponse): ChatAttachment {
  const type = normalizeAttachmentType(value.type, value.content_type)

  return {
    type,
    fileId: value.file_id,
    mediaType: value.content_type,
    filename: value.filename,
    url: value.url,
  }
}

function normalizeContextNodeKind(value: unknown, src?: string): ChatContextNodeKind {
  if (value === 'text' || value === 'image' || value === 'video') return value
  if (src?.match(/\.(mp4|webm|mov)(\?|$)/i)) return 'video'
  if (src) return 'image'
  return 'text'
}

function mapContextNode(value: Record<string, unknown>): ChatContextNode {
  const src = typeof value.src === 'string'
    ? value.src
    : typeof value.url === 'string'
      ? value.url
      : undefined
  const text = typeof value.text === 'string'
    ? value.text
    : typeof value.content === 'string'
      ? value.content
      : undefined
  const kind = normalizeContextNodeKind(value.kind ?? value.type, src)
  const title = typeof value.title === 'string'
    ? value.title
    : kind === 'text'
      ? '画布文本'
      : kind === 'video'
        ? '画布视频'
        : '画布图片'

  return {
    id: typeof value.id === 'string' ? value.id : `context-${Date.now()}`,
    kind,
    title,
    previewText: text || title,
    url: src,
    src,
    text,
  }
}

function normalizeConversationMode(settings?: ChatSessionSettings) {
  return settings?.mode || DEFAULT_CHAT_MODE
}

export function mapConversation(
  value: ConversationResponse,
  settings?: ChatSessionSettings,
): ChatSession {
  return {
    id: value.conversation_id,
    title: value.title,
    messages: [],
    createdAt: toTimestamp(value.created_at),
    updatedAt: toTimestamp(value.updated_at),
    status: value.status,
    messageCount: value.message_count ?? 0,
    lastMessagePreview: value.last_message_preview ?? '',
    lastMessageRole: value.last_message_role ?? null,
    mode: normalizeConversationMode(settings),
    skillId: settings?.skillId,
    expertId: settings?.expertId,
  }
}

function mapBlockMediaAttachment(block: MessageContentBlockResponse): ChatAttachment | null {
  if (block.type !== 'image' && block.type !== 'video') return null

  const source = block.source
  const mediaType = source?.media_type || source?.mime_type || block.media_type || block.mime_type
  const type = normalizeAttachmentType(block.type, mediaType)

  return {
    type,
    fileId: source?.file_id || block.file_id,
    mediaType: mediaType || fallbackMediaType(type),
    filename: source?.filename || block.filename,
    url: source?.url || block.url || '',
  }
}

function parseMessageBlocks(
  content: MessageResponse['content'],
  legacyAttachments?: Array<Record<string, unknown>>,
) {
  const blocks: ChatContentBlock[] = []
  const attachments: ChatAttachment[] = []
  let text = ''
  let reasoningContent = ''
  let thinkingDisplay: string | undefined

  if (typeof content === 'string') {
    if (content) {
      blocks.push({ type: 'text', text: content })
      text = content
    }
  } else if (Array.isArray(content)) {
    for (const block of content) {
      if (!block || typeof block !== 'object') continue

      if (block.type === 'text' && typeof block.text === 'string') {
        blocks.push({ type: 'text', text: block.text })
        text += block.text
        continue
      }

      if (block.type === 'thinking' && typeof block.thinking === 'string') {
        blocks.push({
          type: 'thinking',
          text: block.thinking,
          display: block.display,
        })
        reasoningContent += block.thinking
        thinkingDisplay = block.display || thinkingDisplay
        continue
      }

      const attachment = mapBlockMediaAttachment(block)
      if (attachment) {
        attachments.push(attachment)
        blocks.push({
          type: attachment.type === 'video' ? 'video' : 'image',
          attachment,
        })
      }
    }
  }

  if (attachments.length === 0 && Array.isArray(legacyAttachments)) {
    for (const attachmentRaw of legacyAttachments) {
      const attachment = mapAttachment(attachmentRaw)
      attachments.push(attachment)
      if (attachment.type === 'image' || attachment.type === 'video') {
        blocks.push({
          type: attachment.type === 'video' ? 'video' : 'image',
          attachment,
        })
      }
    }
  }

  return {
    blocks,
    attachments,
    text,
    reasoningContent,
    thinkingDisplay,
  }
}

export function mapMessage(value: MessageResponse): ChatMessage {
  const parsed = parseMessageBlocks(value.content, value.attachments)
  const contextNodes = Array.isArray(value.context_nodes)
    ? value.context_nodes.map(mapContextNode)
    : []

  return {
    id: value.id,
    role: value.role,
    content: parsed.text,
    attachments: parsed.attachments,
    contextNodes,
    blocks: parsed.blocks,
    seq: value.seq,
    createdAt: toTimestamp(value.created_at),
    reasoningContent: parsed.reasoningContent,
    thinkingDisplay: parsed.thinkingDisplay,
    thinkingMode: parsed.reasoningContent.length > 0,
  }
}

function parseSseChunk(chunk: string): ChatStreamEvent | null {
  const lines = chunk
    .split(/\r?\n/)
    .map(line => line.trimEnd())
    .filter(Boolean)
  let event = 'message'
  const dataLines: string[] = []

  for (const line of lines) {
    if (line.startsWith('event:')) {
      event = line.slice(6).trim()
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trim())
    }
  }

  if (dataLines.length === 0) return null

  const raw = dataLines.join('\n')
  try {
    return {
      event,
      data: JSON.parse(raw) as Record<string, unknown>,
    }
  } catch {
    return {
      event,
      data: { value: raw },
    }
  }
}

function isTerminalStreamEvent(event: ChatStreamEvent) {
  const type = event.data.type
  return type === 'RUN_FINISHED'
    || type === 'RUN_ERROR'
    || type === 'RUN_CANCELLED'
    || event.event === 'error'
}

async function readEventStream(
  response: Response,
  onEvent: (event: ChatStreamEvent) => void,
) {
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(body || `HTTP ${response.status}`)
  }

  const reader = response.body?.getReader()
  if (!reader) throw new Error('No response body')

  const decoder = new TextDecoder()
  let buffer = ''
  let shouldStop = false

  const dispatchEvent = (event: ChatStreamEvent) => {
    onEvent(event)
    if (isTerminalStreamEvent(event)) {
      shouldStop = true
    }
  }

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    buffer += decoder.decode(value, { stream: true })
    const chunks = buffer.split(/\r?\n\r?\n/)
    buffer = chunks.pop() || ''

    for (const chunk of chunks) {
      const event = parseSseChunk(chunk)
      if (event) {
        dispatchEvent(event)
      }
      if (shouldStop) {
        await reader.cancel().catch(() => undefined)
        return
      }
    }
  }

  const event = parseSseChunk(buffer)
  if (event) dispatchEvent(event)
}

function mapSkill(value: SkillResponse): ChatSkill {
  return {
    skillId: value.skill_id,
    name: value.name,
    description: value.description,
    visibility: value.visibility,
    role: value.role,
    requires: value.requires ?? [],
  }
}

function mapExpert(value: ExpertResponse): ChatExpert {
  return {
    id: value.id,
    name: value.name,
    description: value.description,
    source: value.source,
    manualEntry: value.manual_entry,
    availableSkills: value.available_skills ?? [],
    skillCount: value.skill_count,
  }
}

function mapStreamState(value: StreamStateResponse): ChatStreamState {
  return {
    conversationId: value.conversation_id,
    status: value.status,
    partialReply: value.partial_reply || '',
  }
}

function buildModePayload(options: {
  mode: ChatMode
  skillId?: string
  expertId?: string
}) {
  if (options.mode === 'skill') {
    return { skill_id: options.skillId || '' }
  }
  if (options.mode === 'expert') {
    return { expert_id: options.expertId || '' }
  }
  return {}
}

function mapCheckerResult(value: unknown): ChatCheckerResult | undefined {
  if (!value || typeof value !== 'object') return undefined
  const candidate = value as Record<string, unknown>
  return {
    passed: typeof candidate.passed === 'boolean' ? candidate.passed : undefined,
    score: typeof candidate.score === 'number' ? candidate.score : undefined,
    issueCount: typeof candidate.issueCount === 'number' ? candidate.issueCount : undefined,
  }
}

export const chatApi = {
  async listConversations(settings: Record<string, ChatSessionSettings>) {
    const data = await jsonRequest<ConversationListEnvelope | ConversationResponse[]>(
      '/chat/conversations?limit=50&offset=0',
    )
    const conversations = Array.isArray(data) ? data : data.conversations
    return conversations.map(conversation =>
      mapConversation(conversation, settings[conversation.conversation_id]),
    )
  },

  async getConversation(conversationId: string, settings?: ChatSessionSettings) {
    const data = await jsonRequest<ConversationResponse>(`/chat/conversations/${conversationId}`)
    return mapConversation(data, settings)
  },

  async createConversation(title = '新会话') {
    const data = await jsonRequest<ConversationResponse>('/chat/conversations', {
      method: 'POST',
      body: JSON.stringify({ title }),
    })
    return mapConversation(data)
  },

  async updateConversationTitle(conversationId: string, title: string) {
    const data = await jsonRequest<ConversationResponse>(`/chat/conversations/${conversationId}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    })
    return mapConversation(data)
  },

  async deleteConversation(conversationId: string) {
    await jsonRequest<{ status: string, conversation_id: string }>(`/chat/conversations/${conversationId}`, {
      method: 'DELETE',
    })
  },

  async getMessages(conversationId: string, page = 1, pageSize = 200): Promise<ChatMessagePage> {
    const data = await jsonRequest<MessageListResponse>(
      `/chat/conversations/${conversationId}/messages?page=${page}&page_size=${pageSize}`,
    )
    return {
      messages: data.messages.map(mapMessage).sort((a, b) => (a.seq || 0) - (b.seq || 0)),
      pagination: data.pagination,
    }
  },

  async getStreamState(conversationId: string) {
    const data = await jsonRequest<StreamStateResponse>(
      `/chat/conversations/${conversationId}/stream-state`,
    )
    return mapStreamState(data)
  },

  async listSkills() {
    const data = await jsonRequest<SkillResponse[]>('/skills')
    return data.map(mapSkill)
  },

  async listExperts() {
    const data = await jsonRequest<ExpertResponse[]>('/experts')
    return data.map(mapExpert)
  },

  async uploadFile(file: File, conversationId: string) {
    const formData = new FormData()
    formData.append('file', file)
    formData.append('conversation_id', conversationId)

    const response = await fetch(apiUrl('/files/upload'), {
      method: 'POST',
      headers: authHeaders(),
      body: formData,
    })

    return mapUploadToAttachment(await parseJsonResponse<FileUploadResponse>(response))
  },

  async getFileUrl(fileId: string) {
    const data = await jsonRequest<FileUrlResponse>(`/files/${fileId}/url`)
    return data.url
  },

  async sendMessage(options: {
    conversationId: string
    message: string
    attachments: SendAttachmentPayload[]
    contextNodes?: SendContextNodePayload[]
  }): Promise<NonStreamReply> {
    const body = {
      message: options.message,
      attachments: options.attachments,
      context_nodes: options.contextNodes ?? [],
    }
    const data = await jsonRequest<SendMessageResponse>(
      `/chat/conversations/${options.conversationId}/send`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    )

    const assistantMessage = mapMessage({
      id: data.assistant_message_id || `assistant-${Date.now()}`,
      role: 'assistant',
      content: data.content ?? data.reply ?? '',
      seq: 0,
      created_at: new Date().toISOString(),
    })

    return {
      conversationId: data.conversation_id,
      userMessageId: data.user_message_id,
      assistantMessage,
    }
  },

  async streamMessage(options: {
    conversationId: string
    mode: ChatMode
    message: string
    attachments: SendAttachmentPayload[]
    contextNodes?: SendContextNodePayload[]
    skillId?: string
    expertId?: string
    onEvent: (event: ChatStreamEvent) => void
  }) {
    const headers = new Headers()
    headers.set('Content-Type', 'application/json')
    headers.set('Accept', 'text/event-stream')
    for (const [key, value] of Object.entries(authHeaders())) {
      headers.set(key, value)
    }

    const body = {
      message: options.message,
      attachments: options.attachments,
      context_nodes: options.contextNodes ?? [],
      ...buildModePayload(options),
    }

    const response = await fetch(apiUrl(`/chat/conversations/${options.conversationId}/stream`), {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    })

    await readEventStream(response, options.onEvent)
  },

  mapCheckerResult,
}
