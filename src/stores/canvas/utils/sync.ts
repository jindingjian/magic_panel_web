/**
 * 画布同步映射模块，负责把节点和边转换为后端同步 payload。
 */
import {
  getPrimaryMediaFileId,
  getPrimaryMediaStorageUrl,
} from '@/utils/nodeMedia'
import type {
  ApiEdgeSyncCreateItem,
  ApiEdgeSyncUpdateItem,
  ApiNodePayload,
  ApiNodeSyncCreateItem,
  ApiNodeSyncUpdateItem,
} from '@/types/api'
import type {
  AiFlowNode,
  AiNodeData,
} from '@/types/canvas'
import type { SyncableEdge } from '../types'

/**
 * 规范化节点 Payload 数据。
 * 根据节点的类型（文本、图片、视频等），提取并转换其特定的业务数据（如裁剪区域、视频片段、图片比例等），
 * 并封装为后端 API 所要求的 `ApiNodePayload` 格式。
 * 
 * @param data 节点的业务数据 (AiNodeData)
 * @returns 后端 API 兼容的节点 Payload 数据
 */
export function normalizePayload(data: AiNodeData): ApiNodePayload {
  const payload: ApiNodePayload = {
    title: data.title,
    prompt: data.prompt,
  }

  // 1. 处理文本和播放列表类型的节点
  if (data.kind === 'text' || data.kind === 'playlist') {
    payload.res = data.content
    return payload
  }

  // 2. 处理图片节点的宽高比例
  if (data.kind === 'image') {
    payload.aspect_ratio = data.aspectRatio ?? '1:1'
  }

  const storageUrl = getPrimaryMediaStorageUrl(data)
  const fileId = getPrimaryMediaFileId(data)

  // 3. 处理已上传的媒体节点（图片、视频）的 OSS 路径及媒体 URL 信息
  if (storageUrl && (data.kind === 'image' || data.kind === 'video')) {
    payload.res = {
      small: '',
      ossRaw: storageUrl,
    }
    payload.media_urls = [{ type: data.kind, url: storageUrl, file_id: fileId }]
  }

  // 4. 处理裁剪数据（九宫格或局部的媒体裁剪区域）
  if (data.mediaCrop) {
    payload.crop = { ...data.mediaCrop }
  }

  // 5. 处理视频节点的剪辑片段范围信息
  if (data.kind === 'video' && data.clipRange) {
    payload.clip = {
      start_ms: data.clipRange.startMs,
      end_ms: data.clipRange.endMs,
    }
  }

  // 6. 处理视频节点的剪辑来源节点与文件 ID
  if (data.kind === 'video' && data.clipSource) {
    payload.clip_source = {
      node_id: data.clipSource.nodeId,
      file_id: data.clipSource.fileId,
    }
  }

  return payload
}

/**
 * 转换前端节点为后端创建节点的同步 Payload。
 * 
 * @param node 前端 AI 节点对象
 * @returns 包含位置、节点类型、状态及 Payload 数据的后端创建节点请求结构
 */
export function mapNodeCreate(node: AiFlowNode): ApiNodeSyncCreateItem {
  return {
    id: node.id,
    type: node.data.kind,
    title: node.data.title,
    status: node.data.status ?? 'idle',
    position: { x: node.position.x, y: node.position.y },
    payload: normalizePayload(node.data),
  }
}

/**
 * 转换前端节点为后端更新节点的同步 Payload。
 * 
 * @param node 前端 AI 节点对象
 * @returns 包含更新后的位置、标题、状态及 Payload 数据的后端更新节点请求结构
 */
export function mapNodeUpdate(node: AiFlowNode): ApiNodeSyncUpdateItem {
  return {
    id: node.id,
    title: node.data.title,
    status: node.data.status,
    position: { x: node.position.x, y: node.position.y },
    payload: normalizePayload(node.data),
  }
}

/**
 * 转换前端节点为后端更新节点位置的同步 Payload。
 * 仅同步节点在画布上的坐标（x, y），减少数据传输。
 * 
 * @param node 前端 AI 节点对象
 * @returns 仅包含 id 和位置坐标的后端更新节点请求结构
 */
export function mapNodePositionUpdate(node: AiFlowNode): ApiNodeSyncUpdateItem {
  return {
    id: node.id,
    position: { x: node.position.x, y: node.position.y },
  }
}

/**
 * 提取边的附加负载数据。
 * 
 * @param edge 边对象
 * @returns 边的 payload 字典
 */
function edgePayload(edge: SyncableEdge): Record<string, unknown> {
  if (edge.data && typeof edge.data === 'object') {
    return edge.data as Record<string, unknown>
  }
  return {}
}

/**
 * 转换前端边对象为后端创建边的同步 Payload。
 * 
 * @param edge 边对象
 * @returns 后端创建边的请求结构，包含源节点 ID 和目标节点 ID
 */
export function mapEdgeCreate(edge: SyncableEdge): ApiEdgeSyncCreateItem {
  return {
    id: edge.id,
    source_node: edge.source,
    target_node: edge.target,
    payload: edgePayload(edge),
  }
}

/**
 * 转换前端边对象为后端更新边的同步 Payload。
 * 
 * @param edge 边对象
 * @returns 后端更新边的请求结构
 */
export function mapEdgeUpdate(edge: SyncableEdge): ApiEdgeSyncUpdateItem {
  return {
    id: edge.id,
    source_node: edge.source,
    target_node: edge.target,
    payload: edgePayload(edge),
  }
}

/**
 * 计算节点的唯一同步特征签名（基于其序列化的更新 Payload 字符串）。
 * 用于比对节点数据是否发生了实质性修改，以决定是否需要向后端触发同步。
 * 
 * @param node 节点对象
 * @returns 节点的序列化特征字符串
 */
export function syncNodeSignature(node: AiFlowNode) {
  return JSON.stringify(mapNodeUpdate(node))
}

/**
 * 计算边的唯一同步特征签名（基于其序列化的更新 Payload 字符串）。
 * 用于比对边连接关系是否发生了实质性修改，以决定是否需要向后端触发同步。
 * 
 * @param edge 边对象
 * @returns 边的序列化特征字符串
 */
export function syncEdgeSignature(edge: SyncableEdge) {
  return JSON.stringify(mapEdgeUpdate(edge))
}
