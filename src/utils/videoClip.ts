import { v4 as uuidv4 } from 'uuid'
import { getFileUrl } from '@/api/files'
import type {
  ClipSource,
  VideoClipJobHandle,
  VideoClipRange,
  VideoClipWorkerRequest,
  VideoClipWorkerResponse,
} from '@/types/videoClip'

export const VIDEO_CLIP_MIN_DURATION_MS = 1000

const VIDEO_CLIP_UNSUPPORTED_MESSAGE = '仅支持 Chromium 视频剪辑'
const VIDEO_CLIP_SOURCE_UNAVAILABLE_MESSAGE = '当前视频源不可剪辑，无法读取字节流'
const VIDEO_CLIP_FETCH_ERROR_PREFIX = 'FETCH_FAILED:'

type PendingWorkerJob = {
  resolve: (blob: Blob) => void
  reject: (error: Error) => void
}

let worker: Worker | null = null
const pendingJobs = new Map<string, PendingWorkerJob>()

function createAbortError() {
  const error = new Error('视频剪辑已取消')
  error.name = 'AbortError'
  return error
}

function isAbortError(error: unknown) {
  return error instanceof Error && error.name === 'AbortError'
}

function normalizeError(error: unknown, fallback: string) {
  if (error instanceof Error) return error
  return new Error(fallback)
}

function isFetchFailureError(error: unknown) {
  return error instanceof Error && error.message.startsWith(VIDEO_CLIP_FETCH_ERROR_PREFIX)
}

function dedupeUrls(urls: Array<string | undefined>) {
  const seen = new Set<string>()
  const result: string[] = []

  for (const url of urls) {
    if (!url || seen.has(url)) continue
    seen.add(url)
    result.push(url)
  }

  return result
}

function buildOutputFileName(source: ClipSource) {
  const rawName = source.fileName?.trim() || 'video'
  const baseName = rawName.replace(/\.[^./\\]+$/, '') || 'video'
  return `${baseName}-clip.mp4`
}

function resolveWorker() {
  if (worker) return worker

  worker = new Worker(
    new URL('../workers/videoClip.worker.ts', import.meta.url),
    { type: 'module' },
  )

  worker.addEventListener('message', (event: MessageEvent<VideoClipWorkerResponse>) => {
    const payload = event.data
    const pending = pendingJobs.get(payload.jobId)
    if (!pending) return

    pendingJobs.delete(payload.jobId)

    if (payload.type === 'success') {
      pending.resolve(payload.blob)
      return
    }

    pending.reject(new Error(payload.message))
  })

  worker.addEventListener('error', event => {
    const error = new Error(event.message || '视频剪辑 Worker 执行失败')
    for (const [jobId, pending] of pendingJobs) {
      pendingJobs.delete(jobId)
      pending.reject(error)
    }
  })

  return worker
}

function runWorkerClipJob(
  sourceUrl: string,
  range: VideoClipRange,
): { jobId: string; promise: Promise<Blob>; abort: () => void } {
  const jobId = uuidv4()
  const workerInstance = resolveWorker()
  let rejectPending: ((error: Error) => void) | null = null

  const promise = new Promise<Blob>((resolve, reject) => {
    rejectPending = reject
    pendingJobs.set(jobId, { resolve, reject })

    const message: VideoClipWorkerRequest = {
      type: 'clip',
      jobId,
      sourceUrl,
      startMs: range.startMs,
      endMs: range.endMs,
    }

    workerInstance.postMessage(message)
  })

  return {
    jobId,
    promise,
    abort: () => {
      pendingJobs.delete(jobId)
      rejectPending?.(createAbortError())
      rejectPending = null
      workerInstance.postMessage({
        type: 'abort',
        jobId,
      } satisfies VideoClipWorkerRequest)
    },
  }
}

export function isVideoClipSupported() {
  return (
    typeof Worker !== 'undefined' &&
    typeof VideoDecoder !== 'undefined' &&
    typeof VideoEncoder !== 'undefined' &&
    typeof AudioDecoder !== 'undefined' &&
    typeof AudioEncoder !== 'undefined'
  )
}

export function getVideoClipUnsupportedReason() {
  return isVideoClipSupported() ? '' : VIDEO_CLIP_UNSUPPORTED_MESSAGE
}

export function startVideoClipJob(source: ClipSource, range: VideoClipRange): VideoClipJobHandle {
  let activeAbort: (() => void) | null = null
  let aborted = false

  const abort = () => {
    aborted = true
    if (activeAbort) activeAbort()
  }

  const promise = (async () => {
    if (!isVideoClipSupported()) {
      throw new Error(VIDEO_CLIP_UNSUPPORTED_MESSAGE)
    }

    if (!Number.isFinite(range.startMs) || !Number.isFinite(range.endMs) || range.startMs < 0 || range.endMs <= range.startMs) {
      throw new Error('剪辑时间区间无效')
    }

    const candidateUrls = dedupeUrls([
      source.displayUrl,
      source.storageUrl,
    ])

    let lastError: Error | null = null

    for (const url of candidateUrls) {
      const job = runWorkerClipJob(url, range)
      activeAbort = job.abort
      try {
        const blob = await job.promise
        return new File([blob], buildOutputFileName(source), { type: 'video/mp4' })
      } catch (error) {
        if (aborted) throw createAbortError()
        lastError = normalizeError(error, VIDEO_CLIP_SOURCE_UNAVAILABLE_MESSAGE)
        if (!isFetchFailureError(lastError)) throw lastError
      }
    }

    if (!source.fileId) {
      throw lastError ?? new Error(VIDEO_CLIP_SOURCE_UNAVAILABLE_MESSAGE)
    }

    try {
      const signedUrl = await getFileUrl(source.fileId)
      if (aborted) throw createAbortError()
      if (!signedUrl) {
        throw new Error(VIDEO_CLIP_SOURCE_UNAVAILABLE_MESSAGE)
      }

      const job = runWorkerClipJob(signedUrl, range)
      activeAbort = job.abort
      const blob = await job.promise
      return new File([blob], buildOutputFileName(source), { type: 'video/mp4' })
    } catch (error) {
      if (aborted || isAbortError(error)) throw createAbortError()
      throw normalizeError(error, VIDEO_CLIP_SOURCE_UNAVAILABLE_MESSAGE)
    }
  })()

  return {
    id: uuidv4(),
    promise,
    abort,
  }
}

export async function clipVideoToFile(source: ClipSource, range: VideoClipRange) {
  return await startVideoClipJob(source, range).promise
}
