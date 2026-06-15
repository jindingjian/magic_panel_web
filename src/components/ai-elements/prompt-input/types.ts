import type { FileUIPart } from 'ai'
import type { Ref } from 'vue'
import type { ChatContextNode } from '@/types/chat'

export interface AttachmentFile extends Omit<FileUIPart, 'type'> {
  id: string
  type: 'image' | 'video' | 'audio' | 'file'
  file?: File
  fileId?: string
  uploadStatus?: 'pending' | 'uploading' | 'uploaded' | 'error'
  uploadError?: string
}

export interface PromptInputMessage {
  text: string
  files: AttachmentFile[]
  contextNodes?: ChatContextNode[]
}

export interface PromptInputContext {
  textInput: Ref<string>
  files: Ref<AttachmentFile[]>
  isLoading: Ref<boolean>
  fileInputRef: Ref<HTMLInputElement | null>
  setTextInput: (val: string) => void
  addFiles: (files: File[] | FileList) => void
  updateFile: (id: string, patch: Partial<AttachmentFile>) => void
  removeFile: (id: string) => void
  clearFiles: () => void
  clearInput: () => void
  openFileDialog: () => void
  submitForm: () => void
}

export const PROMPT_INPUT_KEY = Symbol('PromptInputContext')
