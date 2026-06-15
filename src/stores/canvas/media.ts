/**
 * 画布媒体模块，负责节点媒体上传、图片切分上传和视频剪辑上传流程。
 */
import { uploadFile } from '@/api/files'
import { TYPE_LABELS } from '@/constants/nodePresets'
import { DEFAULT_NODE_BODY_SIZE } from '@/constants/nodeStyles'
import { getConnectedNodePosition } from '@/utils/nodeLayout'
import {
  cropImageToFile,
  getPrimaryMediaFileId,
  getPrimaryMediaStorageUrl,
  getPrimaryMediaUrl,
} from '@/utils/nodeMedia'
import { startVideoClipJob } from '@/utils/videoClip'
import {
  MEDIA_SPLIT_GAP_X,
  MEDIA_SPLIT_GAP_Y,
  MEDIA_SPLIT_GRID_SIZES,
  MEDIA_SPLIT_HEADER_HEIGHT,
  MEDIA_SPLIT_OFFSET_X,
} from './constants'
import type { ApiMediaUrl } from '@/types/api'
import type {
  AiFlowNode,
  AiNodeData,
  MediaSplitGridSize,
  VideoClipRange,
} from '@/types/canvas'
import type { ClipSource, VideoClipJobHandle } from '@/types/videoClip'
import type { StoreValue } from './context'

/**
 * 媒体处理模块依赖的上下文状态与方法。
 */
interface CanvasMediaDeps {
  /** 画布项目 ID */
  projectId: StoreValue<string>
  /** 画布节点列表 */
  nodes: StoreValue<AiFlowNode[]>
  /** 主聚焦节点 ID */
  selectedNodeId: StoreValue<string | null>
  /** 选中节点 ID 集合 */
  selectedNodeIds: StoreValue<Set<string>>
  /** 生成 UUID 方法 */
  createUuid: () => string
  /** 同步队列中追踪节点创建的动作 */
  trackNodeCreate: (node: AiFlowNode) => void
  /** 节点选择应用方法 */
  applySelection: (ids: Iterable<string>, primaryId?: string | null) => void
  /** 边连接逻辑 */
  connect: (params: { source: string; target: string }) => void
  /** 修改节点数据补丁 */
  patchNodeData: (id: string, patch: Partial<AiNodeData>) => void
  /** 触动节点任务生成逻辑 */
  submitNodeById: (nodeId: string, mediaUrlsOverride?: ApiMediaUrl[]) => Promise<void>
}

/**
 * 创建画布多媒体管理子模块（包含本地多媒体上传、九宫格切分与视频剪辑）。
 * 
 * @param deps 依赖项
 */
export function createCanvasMedia(deps: CanvasMediaDeps) {
  // 追踪节点上传 Revision 的映射，用于防范网络竞态覆盖
  const mediaUploadRevisions = new Map<string, number>()
  // 维护节点 ID 到当前正在执行的视频剪辑异步 Job 控制句柄的映射
  const videoClipJobs = new Map<string, VideoClipJobHandle>()
  let mediaUploadRevision = 0

  /**
   * 清除指定节点的媒体运行时状态（如取消剪辑、清除上传锁）。
   */
  function clearNodeMediaRuntime(nodeId: string) {
    mediaUploadRevisions.delete(nodeId)
    videoClipJobs.get(nodeId)?.abort()
    videoClipJobs.delete(nodeId)
  }

  /**
   * 清除画布内所有的媒体上传锁和剪辑异步任务（常在卸载画布或切换项目时调用）。
   */
  function clearAllMediaRuntime() {
    mediaUploadRevisions.clear()
    for (const job of videoClipJobs.values()) job.abort()
    videoClipJobs.clear()
  }

  /**
   * 上传本地媒体文件（图片/视频）并将其关联应用到特定节点中。
   * 采用“双路渲染”机制：优先创建前端临时 Preview URL 占位展示 loading，
   * 同时静默上传至 OSS 资源服务器，成功后再 Patch 为远端 CDN 绝对路径。
   * 
   * @param nodeId 节点 ID
   * @param file 本地 File 文件对象
   */
  async function uploadNodeMedia(nodeId: string, file: File) {
    const node = deps.nodes.value.find(n => n.id === nodeId)
    if (!node?.data) return
    const kind = node.data.kind
    if (kind !== 'image' && kind !== 'video') return

    const { validateMediaFile, buildMediaUploadPayload } = await import('@/utils/nodeMedia')
    const mediaKind = kind as 'image' | 'video'
    const error = validateMediaFile(file, mediaKind)
    if (error) {
      throw new Error(error)
    }

    const revision = ++mediaUploadRevision
    mediaUploadRevisions.set(nodeId, revision)
    const isCurrentUpload = () => mediaUploadRevisions.get(nodeId) === revision
    const shouldPreserveDerivedVideoSize =
      mediaKind === 'video' && Boolean(node.data.clipSource) && Boolean(node.data.mediaSize)
    const preservedMediaSize = shouldPreserveDerivedVideoSize && node.data.mediaSize
      ? { ...node.data.mediaSize }
      : null
    const previewUrl = URL.createObjectURL(file)
    const localUpload: AiNodeData['uploads'] = [
      {
        id: `local-${Date.now()}`,
        url: previewUrl,
        width: 0,
        height: 0,
        mimeType: file.type || undefined,
        fileName: file.name,
        uploadedAt: new Date().toISOString(),
      },
    ]

    // 1. 优先应用本地临时 Preview Blob URL 预览
    Object.assign(node.data, {
      mediaUrl: previewUrl,
      uploads: localUpload,
      mediaSize: preservedMediaSize ?? { ...DEFAULT_NODE_BODY_SIZE[mediaKind] },
    })

    try {
      const localPayload = await buildMediaUploadPayload(file, mediaKind, previewUrl)
      if (!isCurrentUpload()) return

      // 更新带尺寸信息的 Preview
      Object.assign(node.data, {
        mediaUrl: previewUrl,
        uploads: [localPayload.upload],
        mediaSize: preservedMediaSize ?? localPayload.mediaSize,
      })

      // 2. 向后端接口上传文件资产，获取云端唯一 File ID 和 OSS Object Key
      const { data } = await uploadFile(file, deps.projectId.value)
      if (!isCurrentUpload()) return

      const upload = {
        ...localPayload.upload,
        id: data.file_id,
        fileId: data.file_id,
        url: previewUrl,
        objectKey: data.object_key ?? data.url,
        remoteUrl: data.url,
        mimeType: data.content_type,
        uploadedAt: new Date().toISOString(),
      }

      // 3. 成功后 Patch 为远端 OSS 关联，完成持久化
      deps.patchNodeData(nodeId, {
        mediaUrl: previewUrl,
        uploads: [upload],
        mediaSize: preservedMediaSize ?? localPayload.mediaSize,
      })
    } catch (err) {
      if (isCurrentUpload()) {
        deps.patchNodeData(nodeId, {
          mediaUrl: undefined,
          uploads: [],
          mediaSize: undefined,
        })
      }
      throw err
    } finally {
      if (isCurrentUpload()) mediaUploadRevisions.delete(nodeId)
      const currentNode = deps.nodes.value.find(n => n.id === nodeId)
      const stillUsingPreview =
        currentNode?.data.mediaUrl === previewUrl ||
        currentNode?.data.uploads?.some(upload => upload.url === previewUrl)
      if (!stillUsingPreview) URL.revokeObjectURL(previewUrl)
    }
  }

  /**
   * 深度克隆媒体上传记录数组。
   */
  function cloneMediaUploads(uploads: AiNodeData['uploads']) {
    return uploads?.map(upload => ({ ...upload }))
  }

  /**
   * 将大图片节点根据网格大小（如 2x2, 3x3, 4x4）在画布中切割成多个子节点，
   * 并在画布上以矩阵排版放置它们，同时自动建立从父节点到每个子节点的边连接。
   * （仅在前端状态层生成切片边界与坐标，并不触发 OSS 上传）。
   * 
   * @param nodeId 大图节点 ID
   * @param gridSize 网格大小 (2, 3, 4)
   * @returns 新切分生成的子节点数组
   */
  function splitMediaNode(nodeId: string, gridSize: MediaSplitGridSize) {
    if (!MEDIA_SPLIT_GRID_SIZES.has(gridSize)) return []
    const source = deps.nodes.value.find(n => n.id === nodeId)
    if (!source?.data) return []

    const kind = source.data.kind
    if (kind !== 'image' && kind !== 'video') return []

    const mediaUrl = getPrimaryMediaUrl(source.data)
    const storageUrl = getPrimaryMediaStorageUrl(source.data)
    if (!mediaUrl || (mediaUrl.startsWith('blob:') && !storageUrl)) return []

    const bodySize = source.data.mediaSize ?? DEFAULT_NODE_BODY_SIZE[kind]
    const parentCrop = source.data.mediaCrop
    // 计算多级切分下的比例叠加
    const cropRows = (parentCrop?.rows ?? 1) * gridSize
    const cropCols = (parentCrop?.cols ?? 1) * gridSize
    const cropRowOffset = (parentCrop?.row ?? 0) * gridSize
    const cropColOffset = (parentCrop?.col ?? 0) * gridSize
    
    // 子节点在 X 轴上的初始摆放坐标（父节点右侧加偏移量）
    const childStartX = source.position.x + bodySize.width + MEDIA_SPLIT_OFFSET_X
    const childStartY = source.position.y
    const childStrideX = bodySize.width + MEDIA_SPLIT_GAP_X
    const childStrideY = bodySize.height + MEDIA_SPLIT_HEADER_HEIGHT + MEDIA_SPLIT_GAP_Y
    const selectedId = deps.selectedNodeId.value
    const selectedIds = [...deps.selectedNodeIds.value]
    const createdNodes: AiFlowNode[] = []

    // 循环遍历矩阵，计算每个切片子节点的坐标、边界与行列裁剪偏移（mediaCrop）
    for (let row = 0; row < gridSize; row += 1) {
      for (let col = 0; col < gridSize; col += 1) {
        const child: AiFlowNode = {
          id: deps.createUuid(),
          type: 'ai',
          position: {
            x: Math.round(childStartX + col * childStrideX),
            y: Math.round(childStartY + row * childStrideY),
          },
          data: {
            kind,
            title: `${TYPE_LABELS[kind]} ${col + 1},${row + 1}`,
            content: '',
            prompt: source.data.prompt ?? '',
            aspectRatio: source.data.aspectRatio,
            mediaUrl,
            uploads: cloneMediaUploads(source.data.uploads),
            mediaSize: { ...bodySize },
            mediaCrop: {
              rows: cropRows,
              cols: cropCols,
              row: cropRowOffset + row,
              col: cropColOffset + col,
            },
            status: 'idle',
          },
          selected: false,
        }

        createdNodes.push(child)
      }
    }

    deps.nodes.value.push(...createdNodes)
    createdNodes.forEach(deps.trackNodeCreate)
    createdNodes.forEach(node => deps.connect({ source: source.id, target: node.id }))

    deps.applySelection(selectedIds, selectedId)

    return createdNodes
  }

  /**
   * 将大图片节点（通常是 MJ 生成出来的 4 宫格大图）切割，
   * 且真实裁剪为独立的多个文件，并自动上传它们到 OSS 及发起对应的图像任务。
   * 
   * @param nodeId 图片节点 ID
   * @param gridSize 网格切分尺寸（如 2 代表切为 2x2 共 4 张图）
   * @param onProgress 进度汇报回调 (done, total)
   */
  async function splitAndUploadMediaNodes(
    nodeId: string,
    gridSize: MediaSplitGridSize,
    onProgress?: (done: number, total: number) => void,
  ): Promise<{ total: number; failed: number }> {
    const source = deps.nodes.value.find(n => n.id === nodeId)
    if (!source?.data) return { total: 0, failed: 0 }

    const kind = source.data.kind
    if (kind !== 'image') return { total: 0, failed: 0 }

    const measureUrl = getPrimaryMediaUrl(source.data) ?? ''
    if (!measureUrl) return { total: 0, failed: 0 }

    // 1. 前端先在画布上生成子节点占位布局并连接边
    const createdNodes = splitMediaNode(nodeId, gridSize)
    if (!createdNodes.length) return { total: 0, failed: 0 }

    const total = createdNodes.length
    let done = 0
    let failed = 0

    // 2. 遍历执行每一个子节点的裁剪切片生成与独立 OSS 上传流程
    const uploadAndSubmit = async (child: (typeof createdNodes)[number]) => {
      const crop = child.data.mediaCrop
      if (!crop) return

      try {
        // 在本地 Canvas 中真正裁剪图片生成对应的 Blob File 文件对象
        const croppedFile = await cropImageToFile(measureUrl, crop)

        // 上传到 OSS
        await uploadNodeMedia(child.id, croppedFile)

        const storageUrl = getPrimaryMediaStorageUrl(child.data)
        if (!storageUrl) throw new Error('切片上传后未返回存储地址')

        // 清除裁剪标识（已经成为独立的小图文件了，不需要再保留裁剪行列描述了）
        deps.patchNodeData(child.id, { mediaCrop: undefined })

        // 提交小图对应的生成或处理任务
        await deps.submitNodeById(child.id, [{ type: 'image', url: storageUrl }])
      } catch (err) {
        console.error('[splitAndUploadMediaNodes] failed for child', child.id, err)
        failed += 1
        deps.patchNodeData(child.id, {
          status: 'error',
          errorMessage: err instanceof Error ? err.message : '切片上传失败',
        })
      } finally {
        done += 1
        onProgress?.(done, total)
      }
    }

    // 并发处理所有切片的上传与任务提交
    await Promise.all(createdNodes.map(uploadAndSubmit))

    return { total, failed }
  }

  /**
   * 内部方法：构建一个承载剪辑后片段的下游视频节点。
   */
  function createDerivedVideoNode(source: AiFlowNode, range: VideoClipRange) {
    const titleBase = source.data.title.trim() || '视频'
    const sourceBodySize = source.data.mediaSize ?? DEFAULT_NODE_BODY_SIZE.video
    const position = getConnectedNodePosition(source.position, source, 'video', 'source')
    const createdNode: AiFlowNode = {
      id: deps.createUuid(),
      type: 'ai',
      position,
      data: {
        kind: 'video',
        title: `${titleBase} 剪辑`,
        content: '',
        prompt: source.data.prompt ?? '',
        mediaSize: { ...sourceBodySize },
        clipRange: { ...range },
        clipSource: {
          nodeId: source.id,
          fileId: getPrimaryMediaFileId(source.data),
        },
        status: 'loading',
      },
      selected: false,
    }

    deps.nodes.value.push(createdNode)
    deps.trackNodeCreate(createdNode)
    deps.connect({ source: source.id, target: createdNode.id })
    return createdNode
  }

  /**
   * 将指定的视频节点在前端进行切片剪辑，生成新的视频片段节点并上传对应的裁剪片。
   * 
   * @param nodeId 原视频节点 ID
   * @param range 视频开始和结束的裁剪毫秒范围
   */
  async function clipAndUploadVideoNode(nodeId: string, range: VideoClipRange) {
    const source = deps.nodes.value.find(n => n.id === nodeId)
    if (!source?.data || source.data.kind !== 'video') {
      throw new Error('当前节点不是可剪辑的视频节点')
    }

    const displayUrl = getPrimaryMediaUrl(source.data)
    if (!displayUrl) {
      throw new Error('当前视频源不可剪辑，缺少可访问地址')
    }

    // 1. 创建承接剪辑视频的子视频节点对象
    const childNode = createDerivedVideoNode(source, range)
    const clipSource: ClipSource = {
      displayUrl,
      storageUrl: getPrimaryMediaStorageUrl(source.data),
      fileId: getPrimaryMediaFileId(source.data),
      fileName: source.data.uploads?.[0]?.fileName || `${source.data.title || 'video'}.mp4`,
    }

    // 2. 调起 MP4 Muxer/Demuxer 或后端剪辑转码服务对视频开始剪辑
    const job = startVideoClipJob(clipSource, range)
    videoClipJobs.set(childNode.id, job)

    try {
      const file = await job.promise

      if (!deps.nodes.value.some(node => node.id === childNode.id)) return

      // 3. 上传剪辑后的新片段视频文件至 OSS
      await uploadNodeMedia(childNode.id, file)

      if (!deps.nodes.value.some(node => node.id === childNode.id)) return

      deps.patchNodeData(childNode.id, {
        status: 'success',
        clipRange: { ...range },
        clipSource: {
          nodeId: source.id,
          fileId: getPrimaryMediaFileId(source.data),
        },
        errorMessage: undefined,
      })
    } catch (error) {
      if (!deps.nodes.value.some(node => node.id === childNode.id)) return
      deps.patchNodeData(childNode.id, {
        status: 'error',
        errorMessage: error instanceof Error ? error.message : '视频剪辑失败',
      })
      throw error
    } finally {
      if (videoClipJobs.get(childNode.id) === job) {
        videoClipJobs.delete(childNode.id)
      }
    }
  }

  return {
    clearNodeMediaRuntime,
    clearAllMediaRuntime,
    uploadNodeMedia,
    splitMediaNode,
    splitAndUploadMediaNodes,
    clipAndUploadVideoNode,
  }
}
