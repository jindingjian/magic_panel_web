import type { ImageAspectRatio, NodeKind, NodeMediaCrop, NodeStatus } from './canvas'

export type TaskContentType = Extract<NodeKind, 'text' | 'image' | 'video'>
export type TaskMediaType = 'image' | 'video' | 'audio'

/** 后端统一响应 */
export interface ApiResponse<T> {
  code: number
  msg: string
  data: T
}

export interface ApiMediaRes {
  small: string
  ossRaw: string
}

export interface ApiMediaUrl {
  type?: TaskMediaType | string
  url: string
  file_id?: string
}

export interface ApiImageGenerationRes {
  data?: Array<{
    url?: string
    revised_prompt?: string | null
  }>
  size?: string | null
}

export interface ApiNodePayload {
  title?: string
  prompt?: string
  res?: string | Partial<ApiMediaRes> | ApiImageGenerationRes
  media_urls?: ApiMediaUrl[]
  crop?: NodeMediaCrop
  clip?: {
    start_ms: number
    end_ms: number
  }
  clip_source?: {
    node_id: string
    file_id?: string
  }
  aspect_ratio?: ImageAspectRatio
}

export interface ApiCanvasNode {
  id: string
  canvas_id: string
  type: NodeKind
  status: NodeStatus
  position_x: number
  position_y: number
  payload: ApiNodePayload
  created_at: string
  updated_at: string
}

export interface ApiCanvasEdge {
  id: string
  canvas_id: string
  source_node: string
  target_node: string
  payload?: Record<string, unknown>
  created_at: string
  updated_at: string
}

export interface ApiNodePosition {
  x: number
  y: number
}

export interface ApiNodeSyncCreateItem {
  id: string
  type: NodeKind
  title: string
  status: NodeStatus
  position: ApiNodePosition
  payload: ApiNodePayload
}

export interface ApiNodeSyncUpdateItem {
  id: string
  title?: string
  status?: NodeStatus
  position?: ApiNodePosition
  payload?: ApiNodePayload
}

export interface NodeSyncRequest {
  created: ApiNodeSyncCreateItem[]
  updated: ApiNodeSyncUpdateItem[]
  deleted: string[]
}

export interface ApiEdgeSyncCreateItem {
  id: string
  source_node: string
  target_node: string
  payload: Record<string, unknown>
}

export interface ApiEdgeSyncUpdateItem {
  id: string
  source_node?: string
  target_node?: string
  payload?: Record<string, unknown>
}

export interface EdgeSyncRequest {
  created: ApiEdgeSyncCreateItem[]
  updated: ApiEdgeSyncUpdateItem[]
  deleted: string[]
}

export interface TextTaskSubmitRequest {
  prompt: string
  media_urls?: ApiMediaUrl[]
}

export interface ImageTaskSubmitRequest {
  prompt: string
  aspect_ratio?: ImageAspectRatio
  quality?: 'low' | 'medium' | 'high'
  media_urls?: ApiMediaUrl[]
}

export interface VideoTaskSubmitRequest {
  prompt: string
  duration?: number
  resolution?: '480p' | string
  ratio?: ImageAspectRatio
  generate_audio?: boolean
  watermark?: boolean
  media_urls?: ApiMediaUrl[]
}

export interface TaskSubmitResponse {
  task_id: string
}

export interface CanvasTaskResultUrls {
  small?: string | null
  middle?: string | null
  full?: string | null
}

export interface CanvasTaskResultRawPaths {
  small?: string | null
  middle?: string | null
  full?: string | null
}

export interface CanvasTaskResultItem {
  text?: string | null
  urls?: CanvasTaskResultUrls | null
  raw_paths?: CanvasTaskResultRawPaths | null
}

export interface CanvasTaskPayload {
  res?: CanvasTaskResultItem[] | string | Partial<ApiMediaRes> | ApiImageGenerationRes
  media_urls?: ApiMediaUrl[]
}

export interface CanvasTask {
  id: string
  canvas_id: string
  type: TaskContentType | string
  status: NodeStatus
  payload?: CanvasTaskPayload
  error_message?: string | null
  created_at?: string
  updated_at?: string
}

/** POST /files/upload 响应（无 code/msg/data 包装） */
export interface FileUploadResponse {
  file_id: string
  filename: string
  content_type: string
  type: string
  provider?: string
  bucket?: string
  object_key?: string
  url: string
  size: number
}

export interface ApiCanvasDetail {
  id: string
  title: string
  owner_id: string
  created_at: string
  updated_at: string
  nodes: ApiCanvasNode[]
  edges: ApiCanvasEdge[]
}

export interface ApiCanvasListItem {
  id: string
  title: string
  owner_id: string
  created_at: string
  updated_at: string
}
