import type { AiNodeData, NodeKind, NodeMediaSize, NodeMediaUpload } from '@/types/canvas'
import { DEFAULT_NODE_BODY_SIZE } from '@/constants/nodeStyles'

export type MediaKind = 'image' | 'video'

const IMAGE_EXTENSIONS = new Set(['jpeg', 'jpg', 'png'])
const VIDEO_EXTENSIONS = new Set(['mp4', 'mov'])

const IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png'])
const VIDEO_MIME_TYPES = new Set(['video/mp4', 'video/quicktime'])

/** 媒体节点展示区域尺寸上下限 */
export const MEDIA_SIZE_LIMITS = {
  maxWidth: 400,
  maxHeight: 280,
  minWidth: 120,
  minHeight: 120,
} as const

function getExtension(name: string): string {
  const parts = name.split('.')
  return (parts.length > 1 ? parts.pop() : '')?.toLowerCase() ?? ''
}

export function toMediaKind(kind: NodeKind): MediaKind | null {
  if (kind === 'image' || kind === 'video') return kind
  return null
}

export function getAcceptForKind(kind: MediaKind): string {
  if (kind === 'image') {
    return '.jpg,.jpeg,.png,image/jpeg,image/png'
  }
  return '.mp4,.mov,video/mp4,video/quicktime'
}

export function validateMediaFile(file: File, kind: MediaKind): string | null {
  const ext = getExtension(file.name)

  if (kind === 'image') {
    if (!IMAGE_EXTENSIONS.has(ext)) {
      return '仅支持 JPEG、JPG、PNG 格式图片'
    }
    if (file.type && !IMAGE_MIME_TYPES.has(file.type)) {
      return '仅支持 JPEG、JPG、PNG 格式图片'
    }
    return null
  }

  if (!VIDEO_EXTENSIONS.has(ext)) {
    return '仅支持 MP4、MOV 格式视频'
  }
  if (file.type && !VIDEO_MIME_TYPES.has(file.type)) {
    return '仅支持 MP4、MOV 格式视频'
  }
  return null
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(new Error('文件读取失败'))
    reader.readAsDataURL(file)
  })
}

export function getPrimaryMediaUpload(data?: AiNodeData): NodeMediaUpload | undefined {
  return data?.uploads?.[0]
}

export function getPrimaryMediaFileId(data?: AiNodeData): string | undefined {
  return getPrimaryMediaUpload(data)?.fileId
}

export function getPrimaryMediaUrl(data?: AiNodeData): string | undefined {
  return getPrimaryMediaUpload(data)?.url ?? data?.mediaUrl
}

export function getPrimaryMediaStorageUrl(data?: AiNodeData): string | undefined {
  const upload = getPrimaryMediaUpload(data)
  if (upload?.objectKey) return upload.objectKey
  if (upload?.remoteUrl) return upload.remoteUrl
  if (upload?.url && !upload.url.startsWith('blob:')) return upload.url
  if (data?.mediaUrl && !data.mediaUrl.startsWith('blob:')) return data.mediaUrl
  return undefined
}

/** 按原始宽高比适配到节点展示区域 */
export function fitMediaSize(
  naturalWidth: number,
  naturalHeight: number,
  fallback: NodeMediaSize = DEFAULT_NODE_BODY_SIZE.image,
): NodeMediaSize {
  if (!naturalWidth || !naturalHeight) return { ...fallback }

  const { maxWidth, maxHeight, minWidth, minHeight } = MEDIA_SIZE_LIMITS
  let width: number = maxWidth
  let height = width / (naturalWidth / naturalHeight)

  if (height > maxHeight) {
    height = maxHeight
    width = height * (naturalWidth / naturalHeight)
  }
  if (width < minWidth) {
    width = minWidth
    height = width / (naturalWidth / naturalHeight)
  }
  if (height < minHeight) {
    height = minHeight
    width = height * (naturalWidth / naturalHeight)
  }

  return {
    width: Math.round(width),
    height: Math.round(height),
  }
}

export function getImageDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight })
    }
    img.onerror = () => reject(new Error('无法读取图片尺寸'))
    img.src = url
  })
}

export function getVideoDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.onloadedmetadata = () => {
      resolve({ width: video.videoWidth, height: video.videoHeight })
      video.removeAttribute('src')
      video.load()
    }
    video.onerror = () => reject(new Error('无法读取视频尺寸'))
    video.src = url
  })
}

export function createMediaUpload(
  file: File,
  url: string,
  dimensions: { width: number; height: number },
  options?: { id?: string; mimeType?: string },
): NodeMediaUpload {
  return {
    id: options?.id ?? `upload-${Date.now()}`,
    url,
    width: dimensions.width,
    height: dimensions.height,
    mimeType: options?.mimeType ?? (file.type || undefined),
    fileName: file.name,
    uploadedAt: new Date().toISOString(),
  }
}

export async function buildMediaUploadPayload(
  file: File,
  kind: MediaKind,
  mediaUrl: string,
  options?: { uploadId?: string; mimeType?: string; measureUrl?: string },
): Promise<{
  upload: NodeMediaUpload
  mediaSize: NodeMediaSize
  mediaUrl: string
}> {
  const measureUrl = options?.measureUrl ?? mediaUrl
  const dimensions =
    kind === 'video'
      ? await getVideoDimensions(measureUrl)
      : await getImageDimensions(measureUrl)
  const fallback = DEFAULT_NODE_BODY_SIZE[kind]
  const mediaSize = fitMediaSize(dimensions.width, dimensions.height, fallback)
  const upload = createMediaUpload(file, mediaUrl, dimensions, {
    id: options?.uploadId,
    mimeType: options?.mimeType,
  })

  return { upload, mediaSize, mediaUrl }
}

/**
 * 将图片 URL 按 mediaCrop 裁剪区域渲染为一个独立 File 对象
 * @param imageUrl  原图 URL（blob: 或 https:// 均可）
 * @param crop      裁剪描述：rows/cols 为总网格数，row/col 为该格的行列下标（0-based）
 * @param mimeType  输出格式，默认 image/jpeg
 * @param quality   JPEG 质量，默认 0.92
 */
export function cropImageToFile(
  imageUrl: string,
  crop: { rows: number; cols: number; row: number; col: number },
  mimeType = 'image/jpeg',
  quality = 0.92,
): Promise<File> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    if (!imageUrl.startsWith('blob:') && !imageUrl.startsWith('data:')) {
      img.crossOrigin = 'anonymous'
    }
    img.onload = () => {
      const srcW = img.naturalWidth
      const srcH = img.naturalHeight
      const cellW = srcW / crop.cols
      const cellH = srcH / crop.rows
      const sx = Math.round(crop.col * cellW)
      const sy = Math.round(crop.row * cellH)
      const sw = Math.round(cellW)
      const sh = Math.round(cellH)

      const canvas = document.createElement('canvas')
      canvas.width = sw
      canvas.height = sh
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        reject(new Error('无法创建 Canvas 上下文'))
        return
      }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh)
      canvas.toBlob(
        blob => {
          if (!blob) {
            reject(new Error('Canvas 导出失败'))
            return
          }
          const ext = mimeType === 'image/png' ? 'png' : 'jpg'
          resolve(new File([blob], `crop_${crop.row}_${crop.col}.${ext}`, { type: mimeType }))
        },
        mimeType,
        quality,
      )
    }
    img.onerror = () => reject(new Error('无法加载图片'))
    img.src = imageUrl
  })
}

/** 旧数据仅有 mediaUrl 时补齐 uploads */
export function normalizeNodeMediaData(data: AiNodeData): AiNodeData {
  if (data.uploads?.length) {
    const primary = data.uploads[0]!
    return {
      ...data,
      mediaUrl: data.mediaUrl ?? primary.url,
    }
  }

  if (!data.mediaUrl) return data

  const fallback = DEFAULT_NODE_BODY_SIZE[data.kind] ?? DEFAULT_NODE_BODY_SIZE.image
  return {
    ...data,
    uploads: [
      {
        id: 'legacy',
        url: data.mediaUrl,
        width: 0,
        height: 0,
      },
    ],
    mediaSize: data.mediaSize ?? { ...fallback },
  }
}
