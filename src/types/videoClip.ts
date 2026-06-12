import type { VideoClipRange } from './canvas'

export interface ClipSource {
  displayUrl?: string
  storageUrl?: string
  fileId?: string
  fileName?: string
}

export interface VideoClipWorkerClipRequest {
  type: 'clip'
  jobId: string
  sourceUrl: string
  startMs: number
  endMs: number
}

export interface VideoClipWorkerAbortRequest {
  type: 'abort'
  jobId: string
}

export type VideoClipWorkerRequest =
  | VideoClipWorkerClipRequest
  | VideoClipWorkerAbortRequest

export interface VideoClipWorkerSuccessResponse {
  type: 'success'
  jobId: string
  blob: Blob
}

export interface VideoClipWorkerErrorResponse {
  type: 'error'
  jobId: string
  message: string
}

export type VideoClipWorkerResponse =
  | VideoClipWorkerSuccessResponse
  | VideoClipWorkerErrorResponse

export interface VideoClipJobHandle {
  id: string
  promise: Promise<File>
  abort: () => void
}

export type { VideoClipRange }
