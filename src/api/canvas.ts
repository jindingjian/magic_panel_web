import http from './http'
import type {
  ApiCanvasDetail,
  ApiCanvasListItem,
  CanvasTask,
  EdgeSyncRequest,
  ImageTaskSubmitRequest,
  NodeSyncRequest,
  TaskSubmitResponse,
  TextTaskSubmitRequest,
  VideoTaskSubmitRequest,
} from '@/types/api'

export function getCanvasList(ownerId?: string) {
  return http.get<ApiCanvasListItem[]>('/canvas', { params: { owner_id: ownerId } })
}

export function getCanvasDetail(canvasId: string) {
  return http.get<ApiCanvasDetail>(`/canvas/${canvasId}`)
}

export function syncCanvasNodes(canvasId: string, request: NodeSyncRequest) {
  return http.post<null>(`/canvas/${canvasId}/nodes/sync`, request)
}

export function syncCanvasEdges(canvasId: string, request: EdgeSyncRequest) {
  return http.post<null>(`/canvas/${canvasId}/edges/sync`, request)
}

export function submitTextTask(canvasId: string, request: TextTaskSubmitRequest) {
  return http.post<TaskSubmitResponse>(`/canvas/${canvasId}/tasks/text`, request)
}

export function submitImageTask(canvasId: string, request: ImageTaskSubmitRequest) {
  return http.post<TaskSubmitResponse>(`/canvas/${canvasId}/tasks/image`, request)
}

export function submitVideoTask(canvasId: string, request: VideoTaskSubmitRequest) {
  return http.post<TaskSubmitResponse>(`/canvas/${canvasId}/tasks/video`, request)
}

export function getCanvasTask(canvasId: string, taskId: string) {
  return http.get<CanvasTask>(`/canvas/${canvasId}/tasks/${taskId}`)
}
