/**
 * 画布任务结果工具模块，负责解析 AI 任务返回并生成节点数据补丁。
 */
import { DEFAULT_NODE_BODY_SIZE } from '@/constants/nodeStyles'
import type {
  ApiImageGenerationRes,
  ApiMediaRes,
  CanvasTask,
  CanvasTaskPayload,
  CanvasTaskResultItem,
  TaskContentType,
} from '@/types/api'
import type {
  AiFlowNode,
  AiNodeData,
  NodeKind,
} from '@/types/canvas'

/**
 * 根据节点类型获取对应的 AI 任务内容类型名称。
 * 用于提交 AI 生成任务时校验或分类。
 * 
 * @param kind 节点类型 (如 text, image, video)
 * @returns 对应的 TaskContentType，若不支持则返回 null
 */
export function taskTypeFromNodeKind(kind: NodeKind): TaskContentType | null {
  if (kind === 'text' || kind === 'image' || kind === 'video') return kind
  return null
}

/**
 * 从任务 Payload 中提取第一个结果条目对象（如果有）。
 * 
 * @param payload 任务的 Payload 数据
 * @returns 第一个结果条目或 undefined
 */
function getTaskResultItem(payload?: CanvasTaskPayload): CanvasTaskResultItem | undefined {
  return Array.isArray(payload?.res) ? payload.res[0] : undefined
}

/**
 * 从任务的 Payload 数据中清洗并提取生成的文本结果。
 * 支持提取结果条目中的 text 字段或直接作为字符串的 res。
 * 
 * @param payload 任务的 Payload 数据
 * @returns 提取出的文本内容，若无则返回 undefined
 */
function getTaskTextResult(payload?: CanvasTaskPayload) {
  const text = getTaskResultItem(payload)?.text
  if (typeof text === 'string') return text
  return typeof payload?.res === 'string' ? payload.res : undefined
}

/**
 * 类型守卫：判断后端任务结果是否为图像生成结果（包含 data 数组结构）。
 * 
 * @param res 待检测的后端结果数据
 * @returns boolean
 */
function isImageGenerationRes(res: unknown): res is ApiImageGenerationRes {
  return typeof res === 'object' && res !== null && 'data' in res
}

/**
 * 类型守卫：判断后端任务结果是否为标准媒体 OSS 响应结构（包含 small 或 ossRaw 属性）。
 * 
 * @param res 待检测的后端结果数据
 * @returns boolean
 */
function isMediaRes(res: unknown): res is Partial<ApiMediaRes> {
  return typeof res === 'object' && res !== null && ('small' in res || 'ossRaw' in res)
}

/**
 * 从 AI 异步任务的结果（Payload）中清洗并提取可访问的媒体文件在线 URL。
 * 兼容处理了不同后端接口返回的多种格式（标准化 URL、MJ 图像生成数组、直接的 OSS 响应、历史媒体列表）。
 * 
 * @param payload 任务的 Payload 数据
 * @param kind 媒体节点类型（image 或 video）
 * @returns 最终清洗得到的媒体 URL，如果未提取到则返回 undefined
 */
function getTaskMediaUrl(payload: CanvasTaskPayload | undefined, kind: Extract<NodeKind, 'image' | 'video'>) {
  // 1. 优先尝试提取标准化的 urls 字段
  const standardizedUrl = [
    getTaskResultItem(payload)?.urls?.small,
    getTaskResultItem(payload)?.urls?.middle,
    getTaskResultItem(payload)?.urls?.full,
  ].find((value): value is string => typeof value === 'string' && value.length > 0)
  if (standardizedUrl) return standardizedUrl

  const res = payload?.res
  // 2. 尝试提取 AI 生成图像格式中的 url
  if (isImageGenerationRes(res)) {
    const generatedUrl = res.data?.find(item => item.url)?.url
    if (generatedUrl) return generatedUrl
  }
  // 3. 尝试提取直接 OSS 存储结构的 URL (优先取缩略图 small，其次取大图 ossRaw)
  if (isMediaRes(res)) {
    const mediaUrl = res.small || res.ossRaw
    if (mediaUrl) return mediaUrl
  }

  // 4. 尝试从 media_urls 中寻找类型匹配且有值的条目
  const matchedMedia = payload?.media_urls?.find(item => item.type === kind && item.url)
  const firstMedia = payload?.media_urls?.find(item => item.url)
  if (matchedMedia?.url) return matchedMedia.url
  if (firstMedia?.url) return firstMedia.url

  return undefined
}

/**
 * 从 AI 异步任务的结果中提取媒体文件在 OSS 中的存储路径/标识符 (Object Key)。
 * 用于标识该媒体资产的唯一存储地址。
 * 
 * @param payload 任务的 Payload 数据
 * @param kind 媒体节点类型（image 或 video）
 * @returns 最终提取的 OSS 存储路径或 URL，若无则返回 undefined
 */
function getTaskMediaStoragePath(payload: CanvasTaskPayload | undefined, kind: Extract<NodeKind, 'image' | 'video'>) {
  // 1. 优先从标准化的 raw_paths 中提取
  const standardizedPath = [
    getTaskResultItem(payload)?.raw_paths?.full,
    getTaskResultItem(payload)?.raw_paths?.middle,
    getTaskResultItem(payload)?.raw_paths?.small,
  ].find((value): value is string => typeof value === 'string' && value.length > 0)
  if (standardizedPath) return standardizedPath

  // 2. 兜底尝试从 media_urls 中匹配
  const matchedMedia = payload?.media_urls?.find(item => item.type === kind && item.url)
  const firstMedia = payload?.media_urls?.find(item => item.url)
  if (matchedMedia?.url) return matchedMedia.url
  if (firstMedia?.url) return firstMedia.url

  // 3. 兜底尝试从 ossRaw 中提取
  const res = payload?.res
  if (isMediaRes(res)) return res.ossRaw || res.small

  return undefined
}

/**
 * 解析已完成的 AI 异步任务结果，并生成对应的节点数据更新 Patch 补丁对象。
 * 针对文本、图片、视频节点类型分别提取各自生成的资源（内容或 URL/OSS 资产信息），
 * 同时重置错误消息。
 * 
 * @param node 对应的画布节点对象
 * @param task 异步任务数据对象
 * @returns 能够直接 Merge 到节点 data 上的局部补丁对象 (Partial<AiNodeData>)
 */
export function taskResultPatch(node: AiFlowNode, task: CanvasTask): Partial<AiNodeData> {
  const kind = node.data.kind

  // 1. 处理文本和播放列表类型的节点更新
  if (kind === 'text' || kind === 'playlist') {
    const content = getTaskTextResult(task.payload)
    return content === undefined ? { errorMessage: undefined } : { content, errorMessage: undefined }
  }

  // 2. 处理多媒体类型的节点更新
  if (kind === 'image' || kind === 'video') {
    const url = getTaskMediaUrl(task.payload, kind)
    const objectKey = getTaskMediaStoragePath(task.payload, kind)
    if (!url) return { errorMessage: undefined }

    return {
      mediaUrl: url,
      uploads: [
        {
          id: task.id,
          url,
          width: 0,
          height: 0,
          objectKey,
          remoteUrl: url,
          uploadedAt: task.updated_at ?? new Date().toISOString(),
        },
      ],
      mediaSize: node.data.mediaSize ?? { ...DEFAULT_NODE_BODY_SIZE[kind] },
      mediaCrop: undefined,
      errorMessage: undefined,
    }
  }

  return { errorMessage: undefined }
}
