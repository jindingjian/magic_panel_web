import type {
  ApiCanvasDetail,
  ApiCanvasNode,
  ApiImageGenerationRes,
  ApiMediaUrl,
  ApiMediaRes,
  ApiNodePayload,
} from '@/types/api'
import type {
  AiFlowNode,
  CanvasEdge,
  CanvasProject,
  NodeClipSource,
  NodeKind,
  NodeMediaCrop,
  VideoClipRange,
} from '@/types/canvas'

function isMediaRes(res: unknown): res is Partial<ApiMediaRes> {
  return typeof res === 'object' && res !== null && ('small' in res || 'ossRaw' in res)
}

function isImageGenerationRes(res: unknown): res is ApiImageGenerationRes {
  return typeof res === 'object' && res !== null && 'data' in res
}

function getPayloadMediaDisplayUrl(payload: ApiNodePayload, kind: NodeKind): string | undefined {
  if (isImageGenerationRes(payload.res)) {
    const generatedUrl = payload.res.data?.find(item => item.url)?.url
    if (generatedUrl) return generatedUrl
  }
  if (isMediaRes(payload.res) && payload.res.small) return payload.res.small

  const matchedMedia = payload.media_urls?.find(item => item.type === kind && item.url)
  const firstMedia = payload.media_urls?.find(item => item.url)
  if (matchedMedia?.url) return matchedMedia.url
  if (firstMedia?.url) return firstMedia.url
  if (isMediaRes(payload.res)) return payload.res.small || payload.res.ossRaw
  return undefined
}

function getPayloadMediaItem(payload: ApiNodePayload, kind: NodeKind): ApiMediaUrl | undefined {
  const matchedMedia = payload.media_urls?.find(item => item.type === kind && item.url)
  if (matchedMedia?.url) return matchedMedia
  return payload.media_urls?.find(item => item.url)
}

function getPayloadMediaStorageUrl(payload: ApiNodePayload, kind: NodeKind): string | undefined {
  if (isMediaRes(payload.res) && payload.res.ossRaw) return payload.res.ossRaw

  const matchedMedia = payload.media_urls?.find(item => item.type === kind && item.url)
  const firstMedia = payload.media_urls?.find(item => item.url)
  if (matchedMedia?.url) return matchedMedia.url
  if (firstMedia?.url) return firstMedia.url
  if (isMediaRes(payload.res)) return payload.res.small
  return undefined
}

function isVideoClipRange(value: unknown): value is VideoClipRange {
  if (typeof value !== 'object' || value === null) return false
  const range = value as Record<string, unknown>
  return (
    Number.isFinite(range.start_ms) &&
    Number.isFinite(range.end_ms) &&
    Number(range.start_ms) >= 0 &&
    Number(range.end_ms) > Number(range.start_ms)
  )
}

function isNodeClipSource(value: unknown): value is NodeClipSource {
  if (typeof value !== 'object' || value === null) return false
  const source = value as Record<string, unknown>
  return typeof source.node_id === 'string' && source.node_id.length > 0
}

function isNodeMediaCrop(crop: unknown): crop is NodeMediaCrop {
  if (typeof crop !== 'object' || crop === null) return false
  const value = crop as Record<string, unknown>
  return (
    Number.isInteger(value.rows) &&
    Number.isInteger(value.cols) &&
    Number.isInteger(value.row) &&
    Number.isInteger(value.col) &&
    Number(value.rows) > 0 &&
    Number(value.cols) > 0 &&
    Number(value.row) >= 0 &&
    Number(value.col) >= 0 &&
    Number(value.row) < Number(value.rows) &&
    Number(value.col) < Number(value.cols)
  )
}

function mapNode(apiNode: ApiCanvasNode): AiFlowNode {
  const { payload } = apiNode
  const kind = apiNode.type
  const isTextLike = kind === 'text' || kind === 'playlist'
  const mediaUrl =
    !isTextLike ? getPayloadMediaDisplayUrl(payload, kind) : undefined
  const storageUrl =
    !isTextLike ? getPayloadMediaStorageUrl(payload, kind) : undefined
  const mediaItem =
    !isTextLike ? getPayloadMediaItem(payload, kind) : undefined
  const content =
    isTextLike && typeof payload.res === 'string' ? payload.res : ''

  return {
    id: apiNode.id,
    type: 'ai',
    position: { x: apiNode.position_x, y: apiNode.position_y },
    data: {
      kind,
      title: payload.title ?? '',
      content,
      prompt: payload.prompt ?? '',
      aspectRatio: payload.aspect_ratio,
      status: apiNode.status,
      mediaUrl,
      uploads: mediaUrl
        ? [{
            id: mediaItem?.file_id ?? apiNode.id,
            url: mediaUrl,
            width: 0,
            height: 0,
            fileId: mediaItem?.file_id,
            objectKey: storageUrl,
            remoteUrl: mediaUrl,
          }]
        : undefined,
      mediaCrop: isNodeMediaCrop(payload.crop) ? payload.crop : undefined,
      clipRange: isVideoClipRange(payload.clip)
        ? {
            startMs: payload.clip.start_ms,
            endMs: payload.clip.end_ms,
          }
        : undefined,
      clipSource: isNodeClipSource(payload.clip_source)
        ? {
            nodeId: payload.clip_source.node_id,
            fileId: payload.clip_source.file_id,
          }
        : undefined,
    },
  }
}

export function mapCanvasDetailToProject(detail: ApiCanvasDetail): CanvasProject {
  return {
    id: detail.id,
    name: detail.title,
    updatedAt: detail.updated_at,
    nodes: detail.nodes.map(mapNode),
    edges: detail.edges.map(
      (e): CanvasEdge => ({
        id: e.id,
        source: e.source_node,
        target: e.target_node,
      }),
    ),
  }
}
