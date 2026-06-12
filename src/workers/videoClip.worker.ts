/// <reference lib="webworker" />

import * as MP4Box from 'mp4box'
import { ArrayBufferTarget, Muxer } from 'mp4-muxer'
import type { AudioSampleEntry, Movie, Sample, Track, VisualSampleEntry } from 'mp4box'
import type { VideoClipWorkerRequest, VideoClipWorkerResponse } from '@/types/videoClip'

const AAC_DECODER_SPECIFIC_INFO_TAG = 0x05
const DEFAULT_AUDIO_BITRATE = 128_000
const DEFAULT_FRAME_RATE = 30
const AAC_SAMPLE_RATE_INDEXES = new Map<number, number>([
  [96_000, 0],
  [88_200, 1],
  [64_000, 2],
  [48_000, 3],
  [44_100, 4],
  [32_000, 5],
  [24_000, 6],
  [22_050, 7],
  [16_000, 8],
  [12_000, 9],
  [11_025, 10],
  [8_000, 11],
  [7_350, 12],
])

type ParsedMp4Source = {
  info: Movie
  videoTrack: Track
  videoSamples: Sample[]
  audioTrack?: Track
  audioSamples: Sample[]
}

type JobController = {
  aborted: boolean
  abortController: AbortController
}

const scope = self as DedicatedWorkerGlobalScope
const jobs = new Map<string, JobController>()

function postMessage(message: VideoClipWorkerResponse) {
  scope.postMessage(message)
}

function createAbortError() {
  const error = new Error('视频剪辑已取消')
  error.name = 'AbortError'
  return error
}

function throwIfAborted(controller: JobController) {
  if (controller.aborted) throw createAbortError()
}

function toMicroseconds(value: number, timescale: number) {
  return Math.round((value / timescale) * 1_000_000)
}

function fromMillisecondsToTrackTime(valueMs: number, timescale: number) {
  return Math.round((valueMs / 1_000) * timescale)
}

function clampFrameRate(value: number) {
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_FRAME_RATE
  return Math.min(120, Math.max(1, value))
}

function estimateFrameRate(samples: Sample[], timescale: number) {
  if (samples.length < 2) return DEFAULT_FRAME_RATE

  const totalDuration = samples.reduce((sum, sample) => sum + sample.duration, 0)
  if (!totalDuration) return DEFAULT_FRAME_RATE

  return clampFrameRate(samples.length / (totalDuration / timescale))
}

function getVideoDimensions(track: Track) {
  const width = Math.round(track.video?.width || track.track_width || 0)
  const height = Math.round(track.video?.height || track.track_height || 0)
  if (!width || !height) {
    throw new Error('无法解析视频尺寸')
  }
  return { width, height }
}

function getTrackCodec(codec: string | undefined, fallback: string) {
  const value = codec?.trim()
  if (!value) return fallback
  return value
}

function getAacAudioObjectType(codec: string | undefined) {
  const profile = Number(codec?.split('.').at(-1))
  if (Number.isInteger(profile) && profile > 0) {
    return profile
  }
  return 2
}

function buildAacAudioSpecificConfig(
  sampleRate: number,
  numberOfChannels: number,
  audioObjectType: number,
) {
  const sampleRateIndex = AAC_SAMPLE_RATE_INDEXES.get(sampleRate)
  if (sampleRateIndex === undefined) {
    throw new Error(`暂不支持该音频采样率：${sampleRate}`)
  }
  if (!Number.isInteger(numberOfChannels) || numberOfChannels <= 0 || numberOfChannels > 7) {
    throw new Error(`暂不支持该音频声道数：${numberOfChannels}`)
  }
  if (!Number.isInteger(audioObjectType) || audioObjectType <= 0 || audioObjectType > 31) {
    throw new Error(`暂不支持该 AAC 配置类型：${audioObjectType}`)
  }

  return new Uint8Array([
    (audioObjectType << 3) | (sampleRateIndex >> 1),
    ((sampleRateIndex & 0x01) << 7) | (numberOfChannels << 3),
  ])
}

function serializeAvcDecoderDescription(entry: VisualSampleEntry) {
  const avcC = entry.avcC
  if (!avcC) {
    throw new Error('暂不支持该视频编码格式，缺少 avcC 配置')
  }

  const spsList = Array.from(avcC.SPS ?? [])
  const ppsList = Array.from(avcC.PPS ?? [])
  const ext = avcC.ext ? new Uint8Array(avcC.ext) : new Uint8Array()

  let size = 6 + 1 + ext.byteLength
  size += spsList.reduce((sum, nalu) => sum + 2 + nalu.data.byteLength, 0)
  size += ppsList.reduce((sum, nalu) => sum + 2 + nalu.data.byteLength, 0)

  const output = new Uint8Array(size)
  let offset = 0

  output[offset++] = avcC.configurationVersion
  output[offset++] = avcC.AVCProfileIndication
  output[offset++] = avcC.profile_compatibility
  output[offset++] = avcC.AVCLevelIndication
  output[offset++] = 0xfc | (avcC.lengthSizeMinusOne & 0x03)
  output[offset++] = 0xe0 | (spsList.length & 0x1f)

  for (const nalu of spsList) {
    output[offset++] = (nalu.data.byteLength >> 8) & 0xff
    output[offset++] = nalu.data.byteLength & 0xff
    output.set(nalu.data, offset)
    offset += nalu.data.byteLength
  }

  output[offset++] = ppsList.length & 0xff

  for (const nalu of ppsList) {
    output[offset++] = (nalu.data.byteLength >> 8) & 0xff
    output[offset++] = nalu.data.byteLength & 0xff
    output.set(nalu.data, offset)
    offset += nalu.data.byteLength
  }

  if (ext.byteLength > 0) {
    output.set(ext, offset)
    offset += ext.byteLength
  }

  return output.slice(0, offset)
}

function getAudioSpecificConfig(
  entry: AudioSampleEntry,
  options: {
    codec?: string
    sampleRate: number
    numberOfChannels: number
  },
) {
  const esds = (entry as AudioSampleEntry & {
    esds?: {
      esd?: {
        findDescriptor: (tag: number) => { data?: Uint8Array } | undefined
      }
    }
  }).esds

  const dsi = esds?.esd?.findDescriptor?.(AAC_DECODER_SPECIFIC_INFO_TAG)
  if (dsi?.data?.byteLength) {
    return new Uint8Array(dsi.data)
  }

  return buildAacAudioSpecificConfig(
    options.sampleRate,
    options.numberOfChannels,
    getAacAudioObjectType(options.codec),
  )
}

async function fetchSourceBuffer(sourceUrl: string, controller: JobController) {
  throwIfAborted(controller)

  try {
    const response = await fetch(sourceUrl, {
      cache: 'no-store',
      signal: controller.abortController.signal,
    })
    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}`.trim())
    }
    const buffer = await response.arrayBuffer()
    throwIfAborted(controller)
    return buffer
  } catch (error) {
    if (controller.aborted) throw createAbortError()
    const message = error instanceof Error ? error.message : 'unknown fetch error'
    throw new Error(`FETCH_FAILED: ${message}`)
  }
}

async function parseMp4Source(buffer: ArrayBuffer, controller: JobController): Promise<ParsedMp4Source> {
  throwIfAborted(controller)

  return await new Promise<ParsedMp4Source>((resolve, reject) => {
    const file = MP4Box.createFile()
    const extractedSamples = new Map<number, Sample[]>()
    let movieInfo: Movie | null = null
    let videoTrack: Track | undefined
    let audioTrack: Track | undefined

    const maybeResolve = () => {
      if (!movieInfo || !videoTrack) return

      const videoSamples = extractedSamples.get(videoTrack.id) ?? []
      if (videoSamples.length < videoTrack.nb_samples) return

      const audioSamples = audioTrack ? (extractedSamples.get(audioTrack.id) ?? []) : []
      if (audioTrack && audioSamples.length < audioTrack.nb_samples) return

      resolve({
        info: movieInfo,
        videoTrack,
        videoSamples,
        audioTrack,
        audioSamples,
      })
    }

    file.onError = (_module, message) => {
      reject(new Error(message || 'MP4 解析失败'))
    }

    file.onReady = info => {
      movieInfo = info
      videoTrack = info.videoTracks[0]
      audioTrack = info.audioTracks[0]

      if (!videoTrack) {
        reject(new Error('当前视频文件缺少视频轨'))
        return
      }

      file.setExtractionOptions(videoTrack.id, undefined, {
        nbSamples: videoTrack.nb_samples,
      })

      if (audioTrack) {
        file.setExtractionOptions(audioTrack.id, undefined, {
          nbSamples: audioTrack.nb_samples,
        })
      }

      file.start()
      maybeResolve()
    }

    file.onSamples = (trackId, _user, samples) => {
      const current = extractedSamples.get(trackId) ?? []
      current.push(...samples)
      extractedSamples.set(trackId, current)
      maybeResolve()
    }

    const mp4Buffer = buffer as MP4Box.MP4BoxBuffer & { fileStart?: number }
    mp4Buffer.fileStart = 0

    file.appendBuffer(mp4Buffer)
    file.flush()
  })
}

function findVideoDecodeStartIndex(samples: Sample[], clipStartTrackTime: number) {
  let decodeStartIndex = 0

  for (let index = 0; index < samples.length; index += 1) {
    const sample = samples[index]
    if (sample.cts + sample.duration <= clipStartTrackTime) continue
    decodeStartIndex = index
    break
  }

  while (decodeStartIndex > 0 && !samples[decodeStartIndex]?.is_sync) {
    decodeStartIndex -= 1
  }

  return decodeStartIndex
}

function findAudioDecodeStartIndex(samples: Sample[], clipStartTrackTime: number) {
  for (let index = 0; index < samples.length; index += 1) {
    const sample = samples[index]
    if (sample.cts + sample.duration > clipStartTrackTime) {
      return index
    }
  }

  return samples.length
}

function buildVideoDecoderConfig(track: Track, firstSample: Sample) {
  if (!track.codec.startsWith('avc1') && !track.codec.startsWith('avc3')) {
    throw new Error(`暂不支持的视频编码：${track.codec}`)
  }

  const entry = firstSample.description as VisualSampleEntry
  const { width, height } = getVideoDimensions(track)

  return {
    codec: track.codec,
    codedWidth: width,
    codedHeight: height,
    description: serializeAvcDecoderDescription(entry),
  } satisfies VideoDecoderConfig
}

function buildAudioDecoderConfig(track: Track, firstSample: Sample) {
  if (!track.codec.startsWith('mp4a.40.')) {
    throw new Error(`暂不支持的音频编码：${track.codec}`)
  }

  const entry = firstSample.description as AudioSampleEntry
  const sampleRate = track.audio?.sample_rate || entry.getSampleRate()
  const numberOfChannels = track.audio?.channel_count || entry.getChannelCount()

  if (!sampleRate || !numberOfChannels) {
    throw new Error('无法解析音频轨参数')
  }

  return {
    codec: track.codec,
    sampleRate,
    numberOfChannels,
    description: getAudioSpecificConfig(entry, {
      codec: track.codec,
      sampleRate,
      numberOfChannels,
    }),
  } satisfies AudioDecoderConfig
}

async function transcodeVideoTrack(
  muxer: Muxer<ArrayBufferTarget>,
  track: Track,
  samples: Sample[],
  clipStartUs: number,
  clipEndUs: number,
  controller: JobController,
) {
  if (samples.length === 0) {
    throw new Error('视频轨样本为空')
  }

  const decodeStartIndex = findVideoDecodeStartIndex(
    samples,
    fromMillisecondsToTrackTime(clipStartUs / 1_000, track.timescale),
  )
  const decoderConfig = buildVideoDecoderConfig(track, samples[decodeStartIndex]!)
  const { width, height } = getVideoDimensions(track)
  const encoderConfig: VideoEncoderConfig = {
    codec: getTrackCodec(track.codec, 'avc1.42001f'),
    width,
    height,
    bitrate: Math.max(1_500_000, Math.round(width * height * estimateFrameRate(samples, track.timescale) * 0.14)),
    framerate: estimateFrameRate(samples, track.timescale),
    avc: { format: 'avc' },
  }

  const support = await VideoEncoder.isConfigSupported(encoderConfig)
  if (!support.supported) {
    throw new Error('当前浏览器不支持该视频剪辑编码参数')
  }

  let encoderError: Error | null = null
  let decoderError: Error | null = null
  let encodedFrames = 0

  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      try {
        muxer.addVideoChunk(chunk, meta)
      } catch (error) {
        encoderError = error instanceof Error ? error : new Error('视频封装失败')
      }
    },
    error: error => {
      decoderError = error instanceof Error ? error : new Error('视频编码失败')
    },
  })

  const decoder = new VideoDecoder({
    output: frame => {
      try {
        if (frame.timestamp >= clipStartUs && frame.timestamp < clipEndUs) {
          encoder.encode(frame, { keyFrame: encodedFrames === 0 })
          encodedFrames += 1
        }
      } finally {
        frame.close()
      }
    },
    error: error => {
      decoderError = error instanceof Error ? error : new Error('视频解码失败')
    },
  })

  decoder.configure(decoderConfig)
  encoder.configure(encoderConfig)

  try {
    for (let index = decodeStartIndex; index < samples.length; index += 1) {
      throwIfAborted(controller)
      if (encoderError || decoderError) break

      const sample = samples[index]
      if (!sample?.data) continue

      const chunk = new EncodedVideoChunk({
        type: sample.is_sync ? 'key' : 'delta',
        timestamp: toMicroseconds(sample.cts, sample.timescale),
        duration: toMicroseconds(sample.duration, sample.timescale),
        data: sample.data,
      })

      decoder.decode(chunk)
    }

    await decoder.flush()
    await encoder.flush()

    if (decoderError) throw decoderError
    if (encoderError) throw encoderError
    if (encodedFrames === 0) {
      throw new Error('所选时间区间内没有可导出的视频帧')
    }
  } finally {
    decoder.close()
    encoder.close()
  }
}

async function transcodeAudioTrack(
  muxer: Muxer<ArrayBufferTarget>,
  track: Track,
  samples: Sample[],
  clipStartUs: number,
  clipEndUs: number,
  controller: JobController,
) {
  if (samples.length === 0) return

  const decodeStartIndex = findAudioDecodeStartIndex(
    samples,
    fromMillisecondsToTrackTime(clipStartUs / 1_000, track.timescale),
  )

  if (decodeStartIndex >= samples.length) return

  const decoderConfig = buildAudioDecoderConfig(track, samples[decodeStartIndex]!)
  const encoderConfig: AudioEncoderConfig = {
    codec: 'mp4a.40.2',
    sampleRate: decoderConfig.sampleRate,
    numberOfChannels: decoderConfig.numberOfChannels,
    bitrate: DEFAULT_AUDIO_BITRATE,
  }

  const support = await AudioEncoder.isConfigSupported(encoderConfig)
  if (!support.supported) {
    throw new Error('当前浏览器不支持该音频剪辑编码参数')
  }

  let encoderError: Error | null = null
  let decoderError: Error | null = null
  let encodedChunks = 0

  const encoder = new AudioEncoder({
    output: (chunk, meta) => {
      try {
        muxer.addAudioChunk(chunk, meta)
      } catch (error) {
        encoderError = error instanceof Error ? error : new Error('音频封装失败')
      }
    },
    error: error => {
      encoderError = error instanceof Error ? error : new Error('音频编码失败')
    },
  })

  const decoder = new AudioDecoder({
    output: data => {
      try {
        if (data.timestamp >= clipStartUs && data.timestamp < clipEndUs) {
          encoder.encode(data)
          encodedChunks += 1
        }
      } finally {
        data.close()
      }
    },
    error: error => {
      decoderError = error instanceof Error ? error : new Error('音频解码失败')
    },
  })

  decoder.configure(decoderConfig)
  encoder.configure(encoderConfig)

  try {
    for (let index = decodeStartIndex; index < samples.length; index += 1) {
      throwIfAborted(controller)
      if (encoderError || decoderError) break

      const sample = samples[index]
      if (!sample?.data) continue

      const sampleStartUs = toMicroseconds(sample.cts, sample.timescale)
      if (sampleStartUs >= clipEndUs) break

      decoder.decode(new EncodedAudioChunk({
        type: 'key',
        timestamp: sampleStartUs,
        duration: toMicroseconds(sample.duration, sample.timescale),
        data: sample.data,
      }))
    }

    await decoder.flush()
    await encoder.flush()

    if (decoderError) throw decoderError
    if (encoderError) throw encoderError
  } finally {
    decoder.close()
    encoder.close()
  }
}

async function clipMp4Source(
  sourceUrl: string,
  startMs: number,
  endMs: number,
  controller: JobController,
) {
  if (typeof VideoDecoder === 'undefined' || typeof VideoEncoder === 'undefined') {
    throw new Error('当前浏览器不支持视频剪辑')
  }

  if (typeof AudioDecoder === 'undefined' || typeof AudioEncoder === 'undefined') {
    throw new Error('当前浏览器不支持音频剪辑')
  }

  const inputBuffer = await fetchSourceBuffer(sourceUrl, controller)
  const parsed = await parseMp4Source(inputBuffer, controller)
  throwIfAborted(controller)

  const clipStartUs = Math.max(0, Math.round(startMs * 1_000))
  const clipEndUs = Math.max(clipStartUs + 1, Math.round(endMs * 1_000))
  const { width, height } = getVideoDimensions(parsed.videoTrack)
  const audioChannels = parsed.audioTrack?.audio?.channel_count
    ?? ((parsed.audioSamples[0]?.description as AudioSampleEntry | undefined)?.getChannelCount?.() ?? 0)
  const audioSampleRate = parsed.audioTrack?.audio?.sample_rate
    ?? ((parsed.audioSamples[0]?.description as AudioSampleEntry | undefined)?.getSampleRate?.() ?? 0)

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: {
      codec: 'avc',
      width,
      height,
      frameRate: estimateFrameRate(parsed.videoSamples, parsed.videoTrack.timescale),
    },
    audio: audioChannels && audioSampleRate
      ? {
          codec: 'aac',
          numberOfChannels: audioChannels,
          sampleRate: audioSampleRate,
        }
      : undefined,
    fastStart: 'in-memory',
    firstTimestampBehavior: 'cross-track-offset',
  })

  await transcodeVideoTrack(
    muxer,
    parsed.videoTrack,
    parsed.videoSamples,
    clipStartUs,
    clipEndUs,
    controller,
  )

  if (parsed.audioTrack && parsed.audioSamples.length > 0) {
    await transcodeAudioTrack(
      muxer,
      parsed.audioTrack,
      parsed.audioSamples,
      clipStartUs,
      clipEndUs,
      controller,
    )
  }

  throwIfAborted(controller)
  muxer.finalize()

  return new Blob([muxer.target.buffer], { type: 'video/mp4' })
}

scope.addEventListener('message', event => {
  const message = event.data as VideoClipWorkerRequest

  if (message.type === 'abort') {
    const job = jobs.get(message.jobId)
    if (job) {
      job.aborted = true
      job.abortController.abort()
    }
    return
  }

  const controller: JobController = {
    aborted: false,
    abortController: new AbortController(),
  }
  jobs.set(message.jobId, controller)

  void (async () => {
    try {
      const blob = await clipMp4Source(
        message.sourceUrl,
        message.startMs,
        message.endMs,
        controller,
      )

      if (controller.aborted) return

      postMessage({
        type: 'success',
        jobId: message.jobId,
        blob,
      })
    } catch (error) {
      if (controller.aborted || (error instanceof Error && error.name === 'AbortError')) return

      postMessage({
        type: 'error',
        jobId: message.jobId,
        message: error instanceof Error ? error.message : '视频剪辑失败',
      })
    } finally {
      jobs.delete(message.jobId)
    }
  })()
})
