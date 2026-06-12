import type { AiNodeData, UpstreamAttachmentKind, UpstreamNodeAttachment } from '@/types/canvas'
import { getPrimaryMediaUrl } from '@/utils/nodeMedia'
import { getNodeContent, getNodePrompt } from '@/utils/nodeText'

interface GraphNode {
  id: string
  data?: AiNodeData
}

interface GraphEdge {
  source: string
  target: string
}

function toAttachmentKind(kind: AiNodeData['kind'] | undefined): UpstreamAttachmentKind | null {
  if (kind === 'text' || kind === 'image' || kind === 'video') return kind
  return null
}

function getAttachmentPreviewText(data: AiNodeData): string {
  if (data.kind !== 'text') return ''
  return getNodeContent(data).trim() || getNodePrompt(data).trim()
}

/** 将画布节点转换为可被输入框引用的附件信息 */
export function getNodeAttachment(node: GraphNode): UpstreamNodeAttachment | null {
  if (!node.data) return null
  const kind = toAttachmentKind(node.data.kind)
  if (!kind) return null

  return {
    id: node.id,
    kind,
    title: node.data.title,
    previewText: getAttachmentPreviewText(node.data),
    url: getPrimaryMediaUrl(node.data),
  }
}

/** 获取直接上游连接节点中的文本/图片/视频附件信息 */
export function getUpstreamNodeAttachments(
  nodeId: string,
  nodes: GraphNode[],
  edges: GraphEdge[],
): UpstreamNodeAttachment[] {
  const attachments: UpstreamNodeAttachment[] = []
  const seen = new Set<string>()

  for (const edge of edges) {
    if (edge.target !== nodeId) continue
    const source = nodes.find(n => n.id === edge.source)
    if (!source?.data || seen.has(source.id)) continue

    const attachment = getNodeAttachment(source)
    if (!attachment) continue

    attachments.push(attachment)
    seen.add(source.id)
  }

  return attachments
}
