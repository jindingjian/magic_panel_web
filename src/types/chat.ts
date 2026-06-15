/**
 * Chat type definitions shared across store and components.
 */

export interface ToolEvent {
  type: 'tool-call' | 'tool-result'
  toolCallId: string
  toolName: string
  args?: Record<string, unknown>
  result?: string
  expanded: boolean
}

export type ChatMode = 'chat' | 'skill' | 'expert'
export type ChatAttachmentType = 'image' | 'video' | 'audio' | 'file'
export type ChatContextNodeKind = 'text' | 'image' | 'video'

export interface ChatAttachment {
  type: ChatAttachmentType
  fileId?: string
  mediaType: string
  filename?: string
  url: string
}

export interface ChatPendingAttachment {
  type: ChatAttachmentType
  mediaType: string
  filename?: string
  url: string
  file?: File
  fileId?: string
  uploadStatus?: 'pending' | 'uploading' | 'uploaded' | 'error'
  uploadError?: string
}

export interface ChatContextNode {
  id: string
  kind: ChatContextNodeKind
  title: string
  previewText: string
  url?: string
  src?: string
  text?: string
}

export interface ChatTextBlock {
  type: 'text'
  text: string
}

export interface ChatThinkingBlock {
  type: 'thinking'
  text: string
  display?: string
}

export interface ChatMediaBlock {
  type: 'image' | 'video'
  attachment: ChatAttachment
}

export type ChatContentBlock = ChatTextBlock | ChatThinkingBlock | ChatMediaBlock

export interface ChatRunStep {
  id: string
  name: string
  status: 'running' | 'done'
  durationMs?: number
}

export interface ChatCheckerResult {
  passed?: boolean
  score?: number
  issueCount?: number
}

export interface ChatExpertStep {
  summary: string
  detail?: string
}

export interface ChatMessage {
  id?: string
  role: 'user' | 'assistant'
  content: string
  attachments?: ChatAttachment[]
  contextNodes?: ChatContextNode[]
  blocks: ChatContentBlock[]
  seq?: number
  createdAt?: number
  reasoningContent?: string
  thinkingDisplay?: string
  thinkingMode?: boolean
  toolEvents?: ToolEvent[]
  isStreaming?: boolean
  runId?: string
  runSteps?: ChatRunStep[]
  checkerResult?: ChatCheckerResult
  expertSteps?: ChatExpertStep[]
}

export interface ChatSession {
  id: string
  title: string
  messages: ChatMessage[]
  createdAt: number
  updatedAt: number
  status?: 'idle' | 'streaming' | 'done' | 'error' | 'active' | string
  messageCount?: number
  lastMessagePreview?: string
  lastMessageRole?: ChatMessage['role'] | null
  mode: ChatMode
  skillId?: string
  expertId?: string
  isDraft?: boolean
}

export interface ChatSessionSettings {
  mode: ChatMode
  skillId?: string
  expertId?: string
}

export interface ChatSkill {
  skillId: string
  name: string
  description: string
  visibility?: string
  role?: string
  requires: string[]
}

export interface ChatExpert {
  id: string
  name: string
  description: string
  source?: string
  manualEntry?: boolean
  availableSkills: string[]
  skillCount?: number
}

export interface ChatStreamState {
  conversationId: string
  status: 'idle' | 'streaming' | 'done' | 'error' | string
  partialReply: string
}

export const CHAT_MODE_OPTIONS: Array<{ value: ChatMode, label: string }> = [
  { value: 'chat', label: '聊天' },
  { value: 'skill', label: 'Skill' },
  { value: 'expert', label: 'Expert' },
]

export const DEFAULT_CHAT_MODE: ChatMode = 'chat'

export type ToolState =
  | 'input-streaming'
  | 'input-available'
  | 'approval-requested'
  | 'approval-responded'
  | 'output-available'
  | 'output-error'
  | 'output-denied'

export const TOOL_LABELS: Record<string, string> = {
  get_current_time: '查询当前时间',
  get_weather: '查询天气',
  word_count: '统计字数',
}

export function toolLabel(name: string, type: 'tool-call' | 'tool-result'): string {
  const base = TOOL_LABELS[name] ?? name
  return type === 'tool-call' ? `正在${base}` : `已${base}`
}
