/**
 * 画布 AI 任务模块，负责提交任务、轮询结果和维护节点生成状态。
 */
import {
  getCanvasTask,
  submitImageTask,
  submitTextTask,
  submitVideoTask,
} from '@/api/canvas'
import { getNodePrompt } from '@/utils/nodeText'
import { getPromptNodeReferences } from '@/utils/promptReferences'
import { getPrimaryMediaStorageUrl } from '@/utils/nodeMedia'
import { TASK_POLL_MS } from './constants'
import {
  taskResultPatch,
  taskTypeFromNodeKind,
} from './utils/task'
import type {
  ApiMediaUrl,
  ImageTaskSubmitRequest,
  TextTaskSubmitRequest,
  VideoTaskSubmitRequest,
} from '@/types/api'
import type {
  AiFlowNode,
  AiNodeData,
  CanvasEdge,
} from '@/types/canvas'
import type { StoreValue } from './context'
import type { SyncableEdge } from './types'

/**
 * 提交任务数据包描述符结构。
 */
type SubmitTaskDescriptor =
  | { type: 'text'; request: TextTaskSubmitRequest }
  | { type: 'image'; request: ImageTaskSubmitRequest }
  | { type: 'video'; request: VideoTaskSubmitRequest }

/**
 * 任务轮询管理模块依赖的外部上下文。
 */
interface CanvasTasksDeps {
  /** 画布项目 ID */
  projectId: StoreValue<string>
  /** 节点列表 */
  nodes: StoreValue<AiFlowNode[]>
  /** 边列表 */
  edges: StoreValue<CanvasEdge[]>
  /** 当前聚焦激活的节点 */
  activeNode: StoreValue<AiFlowNode | undefined>
  /** 最近一个正在生成的节点 ID */
  generatingNodeId: StoreValue<string | null>
  /** 正在进行 AI 生成的节点 ID 集合 */
  generatingNodeIds: StoreValue<Set<string>>
  /** 更新节点业务数据的 Patch 回调 */
  patchNodeData: (id: string, patch: Partial<AiNodeData>) => void
}

/**
 * 创建画布 AI 异步生成任务流及轮询状态管理器。
 * 
 * @param deps 依赖项
 */
export function createCanvasTasks(deps: CanvasTasksDeps) {
  // 维护节点 ID 到其当前轮询定时器的映射
  const taskPollTimers = new Map<string, ReturnType<typeof setTimeout>>()
  // 维护节点 ID 到其提交生成的云端 Task ID 的映射
  const taskIdsByNodeId = new Map<string, string>()

  /**
   * 检查某个节点是否正在 AI 生成中。
   * 
   * @param id 节点 ID
   */
  function isNodeGenerating(id: string) {
    return deps.generatingNodeIds.value.has(id)
  }

  /**
   * 标记某个节点的生成状态，并更新全局的状态指针。
   */
  function setNodeGenerating(id: string, generating: boolean) {
    const next = new Set(deps.generatingNodeIds.value)
    if (generating) next.add(id)
    else next.delete(id)
    deps.generatingNodeIds.value = next
    deps.generatingNodeId.value = [...next].at(-1) ?? null
  }

  /**
   * 清除指定节点的轮询定时器。
   */
  function clearTaskPollTimer(nodeId: string) {
    const timer = taskPollTimers.get(nodeId)
    if (timer) clearTimeout(timer)
    taskPollTimers.delete(nodeId)
  }

  /**
   * 强行终止并清理指定节点的任务流状态。
   * 
   * @param nodeId 节点 ID
   */
  function stopNodeTask(nodeId: string) {
    clearTaskPollTimer(nodeId)
    taskIdsByNodeId.delete(nodeId)
    setNodeGenerating(nodeId, false)
  }

  /**
   * 清理画布内所有节点的 AI 任务轮询与生成状态（常在重置画布或切换项目时调用）。
   */
  function clearAllTaskPolling() {
    for (const timer of taskPollTimers.values()) {
      clearTimeout(timer)
    }
    taskPollTimers.clear()
    taskIdsByNodeId.clear()
    deps.generatingNodeIds.value = new Set()
    deps.generatingNodeId.value = null
  }

  /**
   * 调度下一次轮询请求。
   * 
   * @param nodeId 节点 ID
   * @param taskId 云端任务 ID
   * @param delay 延迟时间（毫秒）
   */
  function scheduleTaskPoll(nodeId: string, taskId: string, delay = TASK_POLL_MS) {
    clearTaskPollTimer(nodeId)
    const timer = setTimeout(() => {
      taskPollTimers.delete(nodeId)
      void pollCanvasTask(nodeId, taskId)
    }, delay)
    taskPollTimers.set(nodeId, timer)
  }

  /**
   * 轮询单个 AI 任务的接口状态。
   * 在状态为 success 或 error 时更新节点数据并停止轮询。
   * 
   * @param nodeId 节点 ID
   * @param taskId 任务 ID
   */
  async function pollCanvasTask(nodeId: string, taskId: string) {
    if (taskIdsByNodeId.get(nodeId) !== taskId) return
    const node = deps.nodes.value.find(n => n.id === nodeId)
    if (!node) {
      stopNodeTask(nodeId)
      return
    }

    try {
      const { data: task } = await getCanvasTask(deps.projectId.value, taskId)
      console.log('[canvas task]', task)

      if (task.status === 'success' || task.status === 'error') {
        const resultPatch = task.status === 'success'
          ? taskResultPatch(node, task)
          : { errorMessage: task.error_message ?? '任务执行失败' }
        deps.patchNodeData(nodeId, { ...resultPatch, status: task.status })
        stopNodeTask(nodeId)
        return
      }
    } catch (err) {
      console.error('[canvas task] polling failed', err)
    }

    // 状态未完结，继续调度下一次轮询
    if (taskIdsByNodeId.get(nodeId) === taskId) {
      scheduleTaskPoll(nodeId, taskId)
    }
  }

  /**
   * 核心上下文引用解析算法：
   * 分析提示词，解析出引用其它节点（如引用了文本、引图、引视频）的 Token。
   * 如果该引用节点存在且通过边与之相连，则用对应的实际内容或 OSS 地址去替换该引用 Token。
   * 
   * @param node 当前节点
   * @returns 替换后的实际 Prompt，以及伴随携带的关联媒体输入 URL 列表
   */
  function resolveTaskPromptReferences(node: AiFlowNode) {
    const mediaUrls: ApiMediaUrl[] = []
    const mediaSourceIds = new Set<string>()
    const connectedSourceIds = new Set<string>()
    const edgeList = deps.edges.value as unknown as SyncableEdge[]

    // 收集所有连接到本节点上游的节点 ID
    for (const edge of edgeList) {
      if (edge.target === node.id) connectedSourceIds.add(edge.source)
    }
    let prompt = getNodePrompt(node.data)

    // 解析引用的引用标记（如 [node-xxxx]）
    for (const reference of getPromptNodeReferences(prompt)) {
      const source = deps.nodes.value.find(candidate => candidate.id === reference.nodeId)
      // 非连线上游引用的节点，或找不到的节点引用将被清理为空白
      if (!source || !connectedSourceIds.has(source.id)) {
        prompt = prompt.replace(reference.token, '')
        continue
      }

      // 如果引的是文本节点：直接替换为文本内容
      if (source.data.kind === 'text') {
        const text = source.data.content.trim() || source.data.prompt.trim()
        prompt = prompt.replace(reference.token, text)
        continue
      }

      // 如果引的是媒体节点：将媒体 OSS URL 作为输入列表并清除占位 Token
      if (source.data.kind === 'image' || source.data.kind === 'video') {
        const storageUrl = getPrimaryMediaStorageUrl(source.data)
        if (!storageUrl) {
          prompt = prompt.replace(reference.token, '')
          continue
        }
        if (!mediaSourceIds.has(source.id)) {
          mediaSourceIds.add(source.id)
          mediaUrls.push({ type: source.data.kind, url: storageUrl })
        }
        prompt = prompt.replace(reference.token, '')
        continue
      }

      prompt = prompt.replace(reference.token, '')
    }

    return { prompt, mediaUrls }
  }

  /**
   * 构造提交 AI 任务的接口请求 Payload 体。
   */
  function buildTaskSubmitRequest(
    node: AiFlowNode,
    mediaUrlsOverride?: ApiMediaUrl[],
  ): SubmitTaskDescriptor | null {
    const type = taskTypeFromNodeKind(node.data.kind)
    if (!type) return null

    const resolved = resolveTaskPromptReferences(node)
    const prompt = resolved.prompt.trim()
    if (!prompt) return null
    const media_urls = (mediaUrlsOverride ?? resolved.mediaUrls).filter(item => item.url)

    if (type === 'text') {
      return {
        type,
        request: {
          prompt,
          ...(media_urls.length > 0 ? { media_urls } : {}),
        },
      }
    }

    if (type === 'image') {
      return {
        type,
        request: {
          prompt,
          aspect_ratio: node.data.aspectRatio ?? '1:1',
          quality: 'low',
          ...(media_urls.length > 0 ? { media_urls } : {}),
        },
      }
    }

    return {
      type,
      request: {
        prompt,
        duration: 4,
        resolution: '480p',
        ratio: '9:16',
        generate_audio: false,
        watermark: false,
        ...(media_urls.length > 0 ? { media_urls } : {}),
      },
    }
  }

  /**
   * 向云端 AI 接口发起节点生成任务，并拉起轮询。
   * 
   * @param node 对应的节点对象
   * @param mediaUrlsOverride 覆盖自动解析出来的媒体链接（可选）
   */
  async function submitNodeTask(node: AiFlowNode, mediaUrlsOverride?: ApiMediaUrl[]) {
    if (isNodeGenerating(node.id)) return
    const taskDescriptor = buildTaskSubmitRequest(node, mediaUrlsOverride)
    if (!taskDescriptor) return

    setNodeGenerating(node.id, true)
    deps.patchNodeData(node.id, { status: 'loading', errorMessage: undefined })

    try {
      const { data: task } =
        taskDescriptor.type === 'text'
          ? await submitTextTask(deps.projectId.value, taskDescriptor.request)
          : taskDescriptor.type === 'image'
            ? await submitImageTask(deps.projectId.value, taskDescriptor.request)
            : await submitVideoTask(deps.projectId.value, taskDescriptor.request)
      taskIdsByNodeId.set(node.id, task.task_id)
      scheduleTaskPoll(node.id, task.task_id, 0) // 立即触发第一次轮询
    } catch (err) {
      console.error('[canvas task] submit failed for node', node.id, err)
      deps.patchNodeData(node.id, {
        status: 'error',
        errorMessage: err instanceof Error ? err.message : '任务提交失败',
      })
      stopNodeTask(node.id)
    }
  }

  /**
   * 提交当前主聚焦激活的节点任务。
   */
  async function submitActiveNode() {
    const node = deps.activeNode.value
    if (!node) return
    await submitNodeTask(node)
  }

  /**
   * 通过节点 ID 触发其生成任务。
   */
  async function submitNodeById(nodeId: string, mediaUrlsOverride?: ApiMediaUrl[]) {
    const node = deps.nodes.value.find(n => n.id === nodeId)
    if (!node) return
    await submitNodeTask(node, mediaUrlsOverride)
  }

  return {
    isNodeGenerating,
    stopNodeTask,
    clearAllTaskPolling,
    submitActiveNode,
    submitNodeById,
  }
}
