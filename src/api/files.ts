import http from './http'
import { chatApi } from './chat'
import type { FileUploadResponse } from '@/types/api'

export function uploadFile(file: File, conversationId?: string) {
  const form = new FormData()
  form.append('file', file)
  if (conversationId) {
    form.append('conversation_id', conversationId)
  }
  return http.post<FileUploadResponse>('/files/upload', form, {
    baseURL: '/',
  })
}

export function getFileUrl(fileId: string) {
  return chatApi.getFileUrl(fileId)
}
