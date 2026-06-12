import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { Connection } from '@vue-flow/core'
import { v4 as uuidv4 } from 'uuid'
import {
  getCanvasDetail,
  getCanvasTask,
  submitImageTask,
  submitTextTask,
  submitVideoTask,
  syncCanvasEdges,
  syncCanvasNodes,
} from '@/api/canvas'
import { uploadFile } from '@/api/files'
import { mapCanvasDetailToProject } from '@/utils/mapCanvasDetail'
import { NODE_PRESETS, PANEL_CONFIG, TYPE_LABELS } from '@/constants/nodePresets'
import { DEFAULT_NODE_BODY_SIZE } from '@/constants/nodeStyles'
import { getNodePrompt } from '@/utils/nodeText'
import { getPromptNodeReferences, removePromptNodeReferences } from '@/utils/promptReferences'
import { getConnectedNodePosition } from '@/utils/nodeLayout'
import {
  getPrimaryMediaFileId,
  getPrimaryMediaStorageUrl,
  getPrimaryMediaUrl,
  normalizeNodeMediaData,
  cropImageToFile,
} from '@/utils/nodeMedia'
import { startVideoClipJob } from '@/utils/videoClip'
import type {
  ApiEdgeSyncCreateItem,
  ApiEdgeSyncUpdateItem,
  ApiImageGenerationRes,
  ApiMediaRes,
  ApiMediaUrl,
  CanvasTaskPayload,
  CanvasTaskResultItem,
  CanvasTask,
  ApiNodePayload,
  ApiNodeSyncCreateItem,
  ApiNodeSyncUpdateItem,
  ImageTaskSubmitRequest,
  TaskContentType,
  TextTaskSubmitRequest,
  VideoTaskSubmitRequest,
} from '@/types/api'
import type {
  AiFlowNode,
  AiNodeData,
  CanvasEdge,
  CanvasProject,
  ImageAspectRatio,
  MediaSplitGridSize,
  NodeKind,
  NodePreset,
  VideoClipRange,
} from '@/types/canvas'
import type { ClipSource, VideoClipJobHandle } from '@/types/videoClip'

const SYNC_DEBOUNCE_MS = 500
const SYNC_RETRY_MS = 2_000
const TASK_POLL_MS = 1_500
const MEDIA_SPLIT_GRID_SIZES = new Set<number>([2, 3, 4])
const MEDIA_SPLIT_OFFSET_X = 96
const MEDIA_SPLIT_GAP_X = 64
const MEDIA_SPLIT_GAP_Y = 56
const MEDIA_SPLIT_HEADER_HEIGHT = 28

interface SyncableEdge {
  id: string
  source: string
  target: string
  data?: unknown
}

interface NodeSelectionPatch {
  id: string
  selected: boolean
}

export const useCanvasStore = defineStore('canvas', () => {
  const projectId = ref('default')
  const projectName = ref('默认画布')
  const nodes = ref<AiFlowNode[]>([])
  const edges = ref<CanvasEdge[]>([])
  const loading = ref(false)
  const saving = ref(false)
  const generatingNodeId = ref<string | null>(null)
  const generatingNodeIds = ref<Set<string>>(new Set())
  const selectedNodeId = ref<string | null>(null)
  const selectedNodeIds = ref<Set<string>>(new Set())
  const multiSelectionActive = ref(false)
  const syncError = ref<string | null>(null)
  const syncRevision = ref(0)

  const pendingNodeCreates = new Map<string, ApiNodeSyncCreateItem>()
  const pendingNodeUpdates = new Map<string, ApiNodeSyncUpdateItem>()
  const pendingNodeDeletes = new Set<string>()
  const pendingEdgeCreates = new Map<string, ApiEdgeSyncCreateItem>()
  const pendingEdgeUpdates = new Map<string, ApiEdgeSyncUpdateItem>()
  const pendingEdgeDeletes = new Set<string>()
  const locallyRemovedNodeIds = new Set<string>()

  let syncTimer: ReturnType<typeof setTimeout> | null = null
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let flushing = false
  let flushAgain = false
  const taskPollTimers = new Map<string, ReturnType<typeof setTimeout>>()
  const taskIdsByNodeId = new Map<string, string>()
  const mediaUploadRevisions = new Map<string, number>()
  const videoClipJobs = new Map<string, VideoClipJobHandle>()
  let mediaUploadRevision = 0

  const activeNode = computed((): AiFlowNode | undefined => {
    if (selectedNodeId.value) {
      const node = nodes.value.find(n => n.id === selectedNodeId.value)
      if (node) return node
    }
    const selectedIds = [...selectedNodeIds.value]
    for (let index = selectedIds.length - 1; index >= 0; index -= 1) {
      const node = nodes.value.find(n => n.id === selectedIds[index])
      if (node) return node
    }
    return nodes.value.find(n => n.selected)
  })

  /**
   * 获取面板配置
   */
  const panelConfig = computed(() => {
    const kind: NodeKind = activeNode.value?.data?.kind ?? 'text'
    return PANEL_CONFIG[kind] ?? PANEL_CONFIG.text
  })

  const nodePresets = computed(() => NODE_PRESETS)

  const hasPendingSync = computed(() => {
    syncRevision.value
    return hasPendingSyncValue()
  })
  const hasMultiSelection = computed(() => multiSelectionActive.value || selectedNodeIds.value.size > 1)

  function hasPendingSyncValue() {
    return (
      pendingNodeCreates.size > 0 ||
      pendingNodeUpdates.size > 0 ||
      pendingNodeDeletes.size > 0 ||
      pendingEdgeCreates.size > 0 ||
      pendingEdgeUpdates.size > 0 ||
      pendingEdgeDeletes.size > 0
    )
  }

  function touchSyncState() {
    syncRevision.value += 1
  }

  function createUuid() {
    return uuidv4()
  }

  function applySelection(ids: Iterable<string>, primaryId?: string | null) {
    const existingIds = new Set(nodes.value.map(node => node.id))
    const validIds = [...new Set(ids)].filter(id => existingIds.has(id))
    const nextSelectedIds = new Set(validIds)

    selectedNodeIds.value = nextSelectedIds

    let nextPrimaryId: string | null
    if (primaryId && nextSelectedIds.has(primaryId)) {
      nextPrimaryId = primaryId
    } else if (selectedNodeId.value && nextSelectedIds.has(selectedNodeId.value)) {
      nextPrimaryId = selectedNodeId.value
    } else {
      nextPrimaryId = validIds.at(-1) ?? null
    }
    selectedNodeId.value = nextPrimaryId

    nodes.value.forEach(node => {
      node.selected = nextSelectedIds.has(node.id)
    })
  }

  function applyNodeSelectionChanges(changes: NodeSelectionPatch[]) {
    if (changes.length === 0) return

    const nextSelectedIds = new Set(selectedNodeIds.value)
    let primaryId: string | null = null

    for (const change of changes) {
      if (change.selected) {
        nextSelectedIds.add(change.id)
        primaryId = change.id
      } else {
        nextSelectedIds.delete(change.id)
      }
    }

    applySelection(nextSelectedIds, primaryId)
  }

  function setMultiSelectionActive(active: boolean) {
    multiSelectionActive.value = active
  }

  function toggleNodeSelection(id: string) {
    const nextSelectedIds = new Set(selectedNodeIds.value)
    let primaryId: string | null = null

    if (nextSelectedIds.has(id)) {
      nextSelectedIds.delete(id)
    } else {
      nextSelectedIds.add(id)
      primaryId = id
    }

    applySelection(nextSelectedIds, primaryId)
  }

  function setPrimarySelectedNode(id: string) {
    if (!selectedNodeIds.value.has(id)) return
    selectedNodeId.value = id
  }

  function taskTypeFromNodeKind(kind: NodeKind): TaskContentType | null {
    if (kind === 'text' || kind === 'image' || kind === 'video') return kind
    return null
  }

  function getTaskResultItem(payload?: CanvasTaskPayload): CanvasTaskResultItem | undefined {
    return Array.isArray(payload?.res) ? payload.res[0] : undefined
  }

  function getTaskTextResult(payload?: CanvasTaskPayload) {
    const text = getTaskResultItem(payload)?.text
    if (typeof text === 'string') return text
    return typeof payload?.res === 'string' ? payload.res : undefined
  }

  function isImageGenerationRes(res: unknown): res is ApiImageGenerationRes {
    return typeof res === 'object' && res !== null && 'data' in res
  }

  function isMediaRes(res: unknown): res is Partial<ApiMediaRes> {
    return typeof res === 'object' && res !== null && ('small' in res || 'ossRaw' in res)
  }

  function getTaskMediaUrl(payload: CanvasTaskPayload | undefined, kind: Extract<NodeKind, 'image' | 'video'>) {
    const standardizedUrl = [
      getTaskResultItem(payload)?.urls?.small,
      getTaskResultItem(payload)?.urls?.middle,
      getTaskResultItem(payload)?.urls?.full,
    ].find((value): value is string => typeof value === 'string' && value.length > 0)
    if (standardizedUrl) return standardizedUrl

    const res = payload?.res
    if (isImageGenerationRes(res)) {
      const generatedUrl = res.data?.find(item => item.url)?.url
      if (generatedUrl) return generatedUrl
    }
    if (isMediaRes(res)) {
      const mediaUrl = res.small || res.ossRaw
      if (mediaUrl) return mediaUrl
    }

    const matchedMedia = payload?.media_urls?.find(item => item.type === kind && item.url)
    const firstMedia = payload?.media_urls?.find(item => item.url)
    if (matchedMedia?.url) return matchedMedia.url
    if (firstMedia?.url) return firstMedia.url

    return undefined
  }

  function getTaskMediaStoragePath(payload: CanvasTaskPayload | undefined, kind: Extract<NodeKind, 'image' | 'video'>) {
    const standardizedPath = [
      getTaskResultItem(payload)?.raw_paths?.full,
      getTaskResultItem(payload)?.raw_paths?.middle,
      getTaskResultItem(payload)?.raw_paths?.small,
    ].find((value): value is string => typeof value === 'string' && value.length > 0)
    if (standardizedPath) return standardizedPath

    const matchedMedia = payload?.media_urls?.find(item => item.type === kind && item.url)
    const firstMedia = payload?.media_urls?.find(item => item.url)
    if (matchedMedia?.url) return matchedMedia.url
    if (firstMedia?.url) return firstMedia.url

    const res = payload?.res
    if (isMediaRes(res)) return res.ossRaw || res.small

    return undefined
  }

  function taskResultPatch(node: AiFlowNode, task: CanvasTask): Partial<AiNodeData> {
    const kind = node.data.kind

    if (kind === 'text' || kind === 'playlist') {
      const content = getTaskTextResult(task.payload)
      return content === undefined ? { errorMessage: undefined } : { content, errorMessage: undefined }
    }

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

  function isNodeGenerating(id: string) {
    return generatingNodeIds.value.has(id)
  }

  function setNodeGenerating(id: string, generating: boolean) {
    const next = new Set(generatingNodeIds.value)
    if (generating) next.add(id)
    else next.delete(id)
    generatingNodeIds.value = next
    generatingNodeId.value = [...next].at(-1) ?? null
  }

  function clearTaskPollTimer(nodeId: string) {
    const timer = taskPollTimers.get(nodeId)
    if (timer) clearTimeout(timer)
    taskPollTimers.delete(nodeId)
  }

  function stopNodeTask(nodeId: string) {
    clearTaskPollTimer(nodeId)
    taskIdsByNodeId.delete(nodeId)
    setNodeGenerating(nodeId, false)
  }

  function clearAllTaskPolling() {
    for (const timer of taskPollTimers.values()) {
      clearTimeout(timer)
    }
    taskPollTimers.clear()
    taskIdsByNodeId.clear()
    mediaUploadRevisions.clear()
    for (const job of videoClipJobs.values()) job.abort()
    videoClipJobs.clear()
    generatingNodeIds.value = new Set()
    generatingNodeId.value = null
  }

  function scheduleTaskPoll(nodeId: string, taskId: string, delay = TASK_POLL_MS) {
    clearTaskPollTimer(nodeId)
    const timer = setTimeout(() => {
      taskPollTimers.delete(nodeId)
      void pollCanvasTask(nodeId, taskId)
    }, delay)
    taskPollTimers.set(nodeId, timer)
  }

  async function pollCanvasTask(nodeId: string, taskId: string) {
    if (taskIdsByNodeId.get(nodeId) !== taskId) return
    const node = nodes.value.find(n => n.id === nodeId)
    if (!node) {
      stopNodeTask(nodeId)
      return
    }

    try {
      const { data: task } = await getCanvasTask(projectId.value, taskId)
      console.log('[canvas task]', task)

      if (task.status === 'success' || task.status === 'error') {
        const resultPatch = task.status === 'success'
          ? taskResultPatch(node, task)
          : { errorMessage: task.error_message ?? '任务执行失败' }
        patchNodeData(nodeId, { ...resultPatch, status: task.status })
        stopNodeTask(nodeId)
        return
      }
    } catch (err) {
      console.error('[canvas task] polling failed', err)
    }

    if (taskIdsByNodeId.get(nodeId) === taskId) {
      scheduleTaskPoll(nodeId, taskId)
    }
  }

  function normalizePayload(data: AiNodeData): ApiNodePayload {
    const payload: ApiNodePayload = {
      title: data.title,
      prompt: data.prompt,
    }

    if (data.kind === 'text' || data.kind === 'playlist') {
      payload.res = data.content
      return payload
    }

    if (data.kind === 'image') {
      payload.aspect_ratio = data.aspectRatio ?? '1:1'
    }

    const storageUrl = getPrimaryMediaStorageUrl(data)
    const fileId = getPrimaryMediaFileId(data)

    if (storageUrl && (data.kind === 'image' || data.kind === 'video')) {
      payload.res = {
        small: '',
        ossRaw: storageUrl,
      }
      payload.media_urls = [{ type: data.kind, url: storageUrl, file_id: fileId }]
    }
    if (data.mediaCrop) {
      payload.crop = { ...data.mediaCrop }
    }
    if (data.kind === 'video' && data.clipRange) {
      payload.clip = {
        start_ms: data.clipRange.startMs,
        end_ms: data.clipRange.endMs,
      }
    }
    if (data.kind === 'video' && data.clipSource) {
      payload.clip_source = {
        node_id: data.clipSource.nodeId,
        file_id: data.clipSource.fileId,
      }
    }

    return payload
  }

  function mapNodeCreate(node: AiFlowNode): ApiNodeSyncCreateItem {
    return {
      id: node.id,
      type: node.data.kind,
      title: node.data.title,
      status: node.data.status ?? 'idle',
      position: { x: node.position.x, y: node.position.y },
      payload: normalizePayload(node.data),
    }
  }

  function mapNodeUpdate(node: AiFlowNode): ApiNodeSyncUpdateItem {
    return {
      id: node.id,
      title: node.data.title,
      status: node.data.status,
      position: { x: node.position.x, y: node.position.y },
      payload: normalizePayload(node.data),
    }
  }

  function mapNodePositionUpdate(node: AiFlowNode): ApiNodeSyncUpdateItem {
    return {
      id: node.id,
      position: { x: node.position.x, y: node.position.y },
    }
  }

  function edgePayload(edge: SyncableEdge): Record<string, unknown> {
    if (edge.data && typeof edge.data === 'object') {
      return edge.data as Record<string, unknown>
    }
    return {}
  }

  function mapEdgeCreate(edge: SyncableEdge): ApiEdgeSyncCreateItem {
    return {
      id: edge.id,
      source_node: edge.source,
      target_node: edge.target,
      payload: edgePayload(edge),
    }
  }

  function mapEdgeUpdate(edge: SyncableEdge): ApiEdgeSyncUpdateItem {
    return {
      id: edge.id,
      source_node: edge.source,
      target_node: edge.target,
      payload: edgePayload(edge),
    }
  }

  function scheduleSync(delay = SYNC_DEBOUNCE_MS) {
    touchSyncState()
    if (syncTimer) clearTimeout(syncTimer)
    syncTimer = setTimeout(() => {
      syncTimer = null
      void flushSync()
    }, delay)
  }

  function scheduleRetry() {
    if (retryTimer) return
    retryTimer = setTimeout(() => {
      retryTimer = null
      void flushSync()
    }, SYNC_RETRY_MS)
  }

  function trackNodeCreate(node: AiFlowNode) {
    pendingNodeDeletes.delete(node.id)
    pendingNodeCreates.set(node.id, mapNodeCreate(node))
    pendingNodeUpdates.delete(node.id)
    scheduleSync()
  }

  function trackNodeUpdate(node: AiFlowNode, update = mapNodeUpdate(node)) {
    if (pendingNodeDeletes.has(node.id)) return
    const created = pendingNodeCreates.get(node.id)
    if (created) {
      pendingNodeCreates.set(node.id, {
        ...created,
        title: node.data.title,
        status: node.data.status ?? created.status,
        position: update.position ?? created.position,
        payload: update.payload ?? created.payload,
      })
    } else {
      pendingNodeUpdates.set(node.id, {
        ...pendingNodeUpdates.get(node.id),
        ...update,
        id: node.id,
      })
    }
    scheduleSync()
  }

  function trackEdgeCreate(edge: SyncableEdge) {
    pendingEdgeDeletes.delete(edge.id)
    pendingEdgeCreates.set(edge.id, mapEdgeCreate(edge))
    pendingEdgeUpdates.delete(edge.id)
    scheduleSync()
  }

  function trackEdgeUpdate(edge: SyncableEdge) {
    if (pendingEdgeDeletes.has(edge.id)) return
    const created = pendingEdgeCreates.get(edge.id)
    if (created) {
      pendingEdgeCreates.set(edge.id, mapEdgeCreate(edge))
    } else {
      pendingEdgeUpdates.set(edge.id, {
        ...pendingEdgeUpdates.get(edge.id),
        ...mapEdgeUpdate(edge),
      })
    }
    scheduleSync()
  }

  function markNodesRemoved(ids: string[]) {
    if (ids.length === 0) return
    const removed = new Set(ids)

    for (const id of ids) {
      stopNodeTask(id)
      mediaUploadRevisions.delete(id)
      videoClipJobs.get(id)?.abort()
      videoClipJobs.delete(id)
      locallyRemovedNodeIds.add(id)
      const wasCreated = pendingNodeCreates.delete(id)
      pendingNodeUpdates.delete(id)
      if (!wasCreated) pendingNodeDeletes.add(id)
    }

    for (const [edgeId, edge] of pendingEdgeCreates) {
      if (removed.has(edge.source_node) || removed.has(edge.target_node)) {
        pendingEdgeCreates.delete(edgeId)
      }
    }
    for (const [edgeId, edge] of pendingEdgeUpdates) {
      if (
        (edge.source_node && removed.has(edge.source_node)) ||
        (edge.target_node && removed.has(edge.target_node))
      ) {
        pendingEdgeUpdates.delete(edgeId)
      }
    }

    applySelection([...selectedNodeIds.value].filter(id => !removed.has(id)))

    scheduleSync()
  }

  function markEdgesRemoved(edgesToRemove: SyncableEdge[]) {
    const deletedIds: string[] = []

    for (const edge of edgesToRemove) {
      if (locallyRemovedNodeIds.has(edge.source) || locallyRemovedNodeIds.has(edge.target)) {
        pendingEdgeCreates.delete(edge.id)
        pendingEdgeUpdates.delete(edge.id)
        continue
      }

      const wasCreated = pendingEdgeCreates.delete(edge.id)
      pendingEdgeUpdates.delete(edge.id)
      if (!wasCreated) {
        pendingEdgeDeletes.add(edge.id)
        deletedIds.push(edge.id)
      }
    }

    if (edgesToRemove.length > 0) scheduleSync()
    return deletedIds
  }

  function clearPendingNodesSnapshot(snapshot: {
    nodeCreated: ApiNodeSyncCreateItem[]
    nodeUpdated: ApiNodeSyncUpdateItem[]
    nodeDeletedIds: string[]
  }) {
    for (const item of snapshot.nodeCreated) {
      if (pendingNodeCreates.get(item.id) === item) pendingNodeCreates.delete(item.id)
    }
    for (const item of snapshot.nodeUpdated) {
      if (pendingNodeUpdates.get(item.id) === item) pendingNodeUpdates.delete(item.id)
    }
    for (const id of snapshot.nodeDeletedIds) {
      pendingNodeDeletes.delete(id)
      locallyRemovedNodeIds.delete(id)
    }
    touchSyncState()
  }

  function clearPendingEdgesSnapshot(snapshot: {
    edgeCreated: ApiEdgeSyncCreateItem[]
    edgeUpdated: ApiEdgeSyncUpdateItem[]
    edgeDeletedIds: string[]
  }) {
    for (const item of snapshot.edgeCreated) {
      if (pendingEdgeCreates.get(item.id) === item) pendingEdgeCreates.delete(item.id)
    }
    for (const item of snapshot.edgeUpdated) {
      if (pendingEdgeUpdates.get(item.id) === item) pendingEdgeUpdates.delete(item.id)
    }
    for (const id of snapshot.edgeDeletedIds) pendingEdgeDeletes.delete(id)
    touchSyncState()
  }

  async function flushSync() {
    if (flushing) {
      flushAgain = true
      return
    }
    if (!hasPendingSyncValue()) return

    if (syncTimer) {
      clearTimeout(syncTimer)
      syncTimer = null
    }
    if (retryTimer) {
      clearTimeout(retryTimer)
      retryTimer = null
    }

    flushing = true
    saving.value = true
    syncError.value = null

    const nodeCreated = [...pendingNodeCreates.values()]
    const nodeUpdated = [...pendingNodeUpdates.values()]
    const nodeDeleted = [...pendingNodeDeletes]
    const edgeCreated = [...pendingEdgeCreates.values()]
    const edgeUpdated = [...pendingEdgeUpdates.values()]
    const edgeDeleted = [...pendingEdgeDeletes]
    const nodeSnapshot = {
      nodeCreated,
      nodeUpdated,
      nodeDeletedIds: nodeDeleted,
    }
    const edgeSnapshot = {
      edgeCreated,
      edgeUpdated,
      edgeDeletedIds: edgeDeleted,
    }

    let succeeded = false
    try {
      if (nodeCreated.length > 0 || nodeUpdated.length > 0 || nodeDeleted.length > 0) {
        await syncCanvasNodes(projectId.value, {
          created: nodeCreated,
          updated: nodeUpdated,
          deleted: nodeDeleted,
        })
        clearPendingNodesSnapshot(nodeSnapshot)
      }
      if (edgeCreated.length > 0 || edgeUpdated.length > 0 || edgeDeleted.length > 0) {
        await syncCanvasEdges(projectId.value, {
          created: edgeCreated,
          updated: edgeUpdated,
          deleted: edgeDeleted,
        })
        clearPendingEdgesSnapshot(edgeSnapshot)
      }
      succeeded = true
    } catch (err) {
      syncError.value = err instanceof Error ? err.message : '画布同步失败'
      scheduleRetry()
    } finally {
      flushing = false
      saving.value = false
      if (flushAgain || (succeeded && hasPendingSyncValue())) {
        flushAgain = false
        scheduleSync()
      }
    }
  }
  /**
   * 创建节点
   */
  function createNode(preset: NodePreset, position: { x: number; y: number }): AiFlowNode {
    return {
      id: createUuid(),
      type: 'ai',
      position,
      data: {
        kind: preset.key,
        ...preset.data,
      },
    }
  }
  /**
   * 添加节点
   */
  function addNode(preset: NodePreset, position?: { x: number; y: number }) {
    if (preset.key === 'playlist') return
    const offset = nodes.value.length * 50
    const pos = position ?? { x: 200 + offset, y: 150 + offset }
    const node = createNode(preset, pos)
    nodes.value.push(node)
    nodes.value.forEach(n => {
      n.selected = n.id === node.id
    })
    selectNode(node.id)
    trackNodeCreate(node)
    return node
  }
  /**
   * 添加连接节点
   */
  function addConnectedNode(preset: NodePreset, from: { nodeId: string; handleType: 'source' | 'target' }) {
    if (preset.key === 'playlist') return
    const sourceNode = nodes.value.find(n => n.id === from.nodeId)
    if (!sourceNode?.data) return addNode(preset)

    const position = getConnectedNodePosition(sourceNode.position, sourceNode, preset.key, from.handleType)
    const node = addNode(preset, position)
    if (!node) return

    if (from.handleType === 'source') {
      connect({ source: from.nodeId, target: node.id })
    } else {
      connect({ source: node.id, target: from.nodeId })
    }

    return node
  }
  /**
   * 添加默认节点
   */
  function addDefaultNode() {
    addNode(NODE_PRESETS[0]!)
  }
  /**
   * 连接节点
   */
  function connect(params: Connection) {
    if (!params.source || !params.target) return
    const exists = edges.value.some(e => e.source === params.source && e.target === params.target)
    if (exists) return
    const edge = {
      id: createUuid(),
      source: params.source,
      target: params.target,
      animated: true,
    }
    edges.value.push(edge)
    trackEdgeCreate(edge)
  }

  function removeUpstreamAttachment(targetId: string, sourceId: string) {
    const removedEdges: SyncableEdge[] = []
    const edgeList = edges.value as unknown as SyncableEdge[]

    for (let index = edgeList.length - 1; index >= 0; index -= 1) {
      const edge = edgeList[index]
      if (!edge) continue
      if (edge.source === sourceId && edge.target === targetId) {
        removedEdges.push(edge)
        edgeList.splice(index, 1)
      }
    }
    if (removedEdges.length === 0) return

    markEdgesRemoved(removedEdges)
    const targetNode = nodes.value.find(node => node.id === targetId)
    if (targetNode) {
      const prompt = removePromptNodeReferences(targetNode.data.prompt ?? '', sourceId)
      if (prompt !== targetNode.data.prompt) patchNodeData(targetId, { prompt })
    }
  }

  function cloneMediaUploads(uploads: AiNodeData['uploads']) {
    return uploads?.map(upload => ({ ...upload }))
  }

  function createDerivedVideoNode(source: AiFlowNode, range: VideoClipRange) {
    const titleBase = source.data.title.trim() || '视频'
    const sourceBodySize = source.data.mediaSize ?? DEFAULT_NODE_BODY_SIZE.video
    const position = getConnectedNodePosition(source.position, source, 'video', 'source')
    const createdNode: AiFlowNode = {
      id: createUuid(),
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

    nodes.value.push(createdNode)
    trackNodeCreate(createdNode)
    connect({ source: source.id, target: createdNode.id })
    return createdNode
  }

  function splitMediaNode(nodeId: string, gridSize: MediaSplitGridSize) {
    if (!MEDIA_SPLIT_GRID_SIZES.has(gridSize)) return []
    const source = nodes.value.find(n => n.id === nodeId)
    if (!source?.data) return []

    const kind = source.data.kind
    if (kind !== 'image' && kind !== 'video') return []

    const mediaUrl = getPrimaryMediaUrl(source.data)
    const storageUrl = getPrimaryMediaStorageUrl(source.data)
    if (!mediaUrl || (mediaUrl.startsWith('blob:') && !storageUrl)) return []

    const bodySize = source.data.mediaSize ?? DEFAULT_NODE_BODY_SIZE[kind]
    const parentCrop = source.data.mediaCrop
    const cropRows = (parentCrop?.rows ?? 1) * gridSize
    const cropCols = (parentCrop?.cols ?? 1) * gridSize
    const cropRowOffset = (parentCrop?.row ?? 0) * gridSize
    const cropColOffset = (parentCrop?.col ?? 0) * gridSize
    const childStartX = source.position.x + bodySize.width + MEDIA_SPLIT_OFFSET_X
    const childStartY = source.position.y
    const childStrideX = bodySize.width + MEDIA_SPLIT_GAP_X
    const childStrideY = bodySize.height + MEDIA_SPLIT_HEADER_HEIGHT + MEDIA_SPLIT_GAP_Y
    const selectedId = selectedNodeId.value
    const selectedIds = [...selectedNodeIds.value]
    const createdNodes: AiFlowNode[] = []

    for (let row = 0; row < gridSize; row += 1) {
      for (let col = 0; col < gridSize; col += 1) {
        const child: AiFlowNode = {
          id: createUuid(),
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

    nodes.value.push(...createdNodes)
    createdNodes.forEach(trackNodeCreate)
    createdNodes.forEach(node => connect({ source: source.id, target: node.id }))

    applySelection(selectedIds, selectedId)

    return createdNodes
  }
  /**
   * 选择节点
   */
  function selectNode(id: string) {
    setMultiSelectionActive(false)
    applySelection([id], id)
  }
  /**
   * 清除选择
   */
  function clearSelection() {
    setMultiSelectionActive(false)
    applySelection([])
  }
  /**
   * 判断节点是否连接
   */
  function isNodeConnected(nodeId: string): boolean {
    return edges.value.some(e => e.source === nodeId || e.target === nodeId)
  }
  /**
   * 上传节点媒体
   */
  async function uploadNodeMedia(nodeId: string, file: File) {
    const node = nodes.value.find(n => n.id === nodeId)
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

    Object.assign(node.data, {
      mediaUrl: previewUrl,
      uploads: localUpload,
      mediaSize: preservedMediaSize ?? { ...DEFAULT_NODE_BODY_SIZE[mediaKind] },
    })

    try {
      const localPayload = await buildMediaUploadPayload(file, mediaKind, previewUrl)
      if (!isCurrentUpload()) return

      Object.assign(node.data, {
        mediaUrl: previewUrl,
        uploads: [localPayload.upload],
        mediaSize: preservedMediaSize ?? localPayload.mediaSize,
      })

      const { data } = await uploadFile(file, projectId.value)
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

      patchNodeData(nodeId, {
        mediaUrl: previewUrl,
        uploads: [upload],
        mediaSize: preservedMediaSize ?? localPayload.mediaSize,
      })
    } catch (err) {
      if (isCurrentUpload()) {
        patchNodeData(nodeId, {
          mediaUrl: undefined,
          uploads: [],
          mediaSize: undefined,
        })
      }
      throw err
    } finally {
      if (isCurrentUpload()) mediaUploadRevisions.delete(nodeId)
      const currentNode = nodes.value.find(n => n.id === nodeId)
      const stillUsingPreview =
        currentNode?.data.mediaUrl === previewUrl ||
        currentNode?.data.uploads?.some(upload => upload.url === previewUrl)
      if (!stillUsingPreview) URL.revokeObjectURL(previewUrl)
    }
  }
  /**
   * 更新节点数据
   */
  function patchNodeData(id: string, patch: Partial<AiNodeData>) {
    const node = nodes.value.find(n => n.id === id)
    if (!node?.data) return
    Object.assign(node.data, patch)
    trackNodeUpdate(node)
  }
  /**
   * 更新激活节点提示词
   */
  function updateActivePrompt(value: string) {
    const node = activeNode.value
    if (!node) return
    patchNodeData(node.id, { prompt: value })
  }

  function updateActiveAspectRatio(value: ImageAspectRatio) {
    const node = activeNode.value
    if (!node || node.data.kind !== 'image') return
    patchNodeData(node.id, { aspectRatio: value })
  }

  function resolveTaskPromptReferences(node: AiFlowNode) {
    const mediaUrls: ApiMediaUrl[] = []
    const mediaSourceIds = new Set<string>()
    const connectedSourceIds = new Set<string>()
    const edgeList = edges.value as unknown as SyncableEdge[]
    for (const edge of edgeList) {
      if (edge.target === node.id) connectedSourceIds.add(edge.source)
    }
    let prompt = getNodePrompt(node.data)

    for (const reference of getPromptNodeReferences(prompt)) {
      const source = nodes.value.find(candidate => candidate.id === reference.nodeId)
      if (!source || !connectedSourceIds.has(source.id)) {
        prompt = prompt.replace(reference.token, '')
        continue
      }

      if (source.data.kind === 'text') {
        const text = source.data.content.trim() || source.data.prompt.trim()
        prompt = prompt.replace(reference.token, text)
        continue
      }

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

  type SubmitTaskDescriptor =
    | { type: 'text'; request: TextTaskSubmitRequest }
    | { type: 'image'; request: ImageTaskSubmitRequest }
    | { type: 'video'; request: VideoTaskSubmitRequest }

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

  async function submitNodeTask(node: AiFlowNode, mediaUrlsOverride?: ApiMediaUrl[]) {
    if (isNodeGenerating(node.id)) return
    const taskDescriptor = buildTaskSubmitRequest(node, mediaUrlsOverride)
    if (!taskDescriptor) return

    setNodeGenerating(node.id, true)
    patchNodeData(node.id, { status: 'loading', errorMessage: undefined })

    try {
      const { data: task } =
        taskDescriptor.type === 'text'
          ? await submitTextTask(projectId.value, taskDescriptor.request)
          : taskDescriptor.type === 'image'
            ? await submitImageTask(projectId.value, taskDescriptor.request)
            : await submitVideoTask(projectId.value, taskDescriptor.request)
      taskIdsByNodeId.set(node.id, task.task_id)
      scheduleTaskPoll(node.id, task.task_id, 0)
    } catch (err) {
      console.error('[canvas task] submit failed for node', node.id, err)
      patchNodeData(node.id, {
        status: 'error',
        errorMessage: err instanceof Error ? err.message : '任务提交失败',
      })
      stopNodeTask(node.id)
    }
  }

  /**
   * 提交激活节点
   */
  async function submitActiveNode() {
    const node = activeNode.value
    if (!node) return
    await submitNodeTask(node)
  }

  /**
   * 提交指定节点（内部复用）
   */
  async function submitNodeById(nodeId: string, mediaUrlsOverride?: ApiMediaUrl[]) {
    const node = nodes.value.find(n => n.id === nodeId)
    if (!node) return
    await submitNodeTask(node, mediaUrlsOverride)
  }

  /**
   * 快速切分后：为每个子节点裁剪图片并上传，上传成功后提交 async 任务
   * @returns 上传并提交的结果摘要 { total, failed }
   */
  async function splitAndUploadMediaNodes(
    nodeId: string,
    gridSize: MediaSplitGridSize,
    onProgress?: (done: number, total: number) => void,
  ): Promise<{ total: number; failed: number }> {
    const source = nodes.value.find(n => n.id === nodeId)
    if (!source?.data) return { total: 0, failed: 0 }

    const kind = source.data.kind
    if (kind !== 'image') return { total: 0, failed: 0 }

    // 获取原图 URL（优先使用本地的 blob URL，以避免 OSS CORS 403 问题）
    const measureUrl = getPrimaryMediaUrl(source.data) ?? ''

    if (!measureUrl) return { total: 0, failed: 0 }

    // 先创建子节点
    const createdNodes = splitMediaNode(nodeId, gridSize)
    if (!createdNodes.length) return { total: 0, failed: 0 }

    const total = createdNodes.length
    let done = 0
    let failed = 0

    const uploadAndSubmit = async (child: (typeof createdNodes)[number]) => {
      const crop = child.data.mediaCrop
      if (!crop) return

      try {
        // 1. 裁剪原图得到 File
        const croppedFile = await cropImageToFile(measureUrl, crop)

        // 2. 上传裁剪图
        await uploadNodeMedia(child.id, croppedFile)

        const storageUrl = getPrimaryMediaStorageUrl(child.data)
        if (!storageUrl) throw new Error('切片上传后未返回存储地址')

        // 上传后的切片已经是独立图片，不再应用原图裁切参数。
        patchNodeData(child.id, { mediaCrop: undefined })

        // 3. 使用切片自己的上传地址提交 AI async 任务（如有 prompt）
        await submitNodeById(child.id, [{ type: 'image', url: storageUrl }])
      } catch (err) {
        console.error('[splitAndUploadMediaNodes] failed for child', child.id, err)
        failed += 1
        patchNodeData(child.id, {
          status: 'error',
          errorMessage: err instanceof Error ? err.message : '切片上传失败',
        })
      } finally {
        done += 1
        onProgress?.(done, total)
      }
    }

    // 并发执行所有子节点的上传
    await Promise.all(createdNodes.map(uploadAndSubmit))

    return { total, failed }
  }

  async function clipAndUploadVideoNode(nodeId: string, range: VideoClipRange) {
    const source = nodes.value.find(n => n.id === nodeId)
    if (!source?.data || source.data.kind !== 'video') {
      throw new Error('当前节点不是可剪辑的视频节点')
    }

    const displayUrl = getPrimaryMediaUrl(source.data)
    if (!displayUrl) {
      throw new Error('当前视频源不可剪辑，缺少可访问地址')
    }

    const childNode = createDerivedVideoNode(source, range)
    const clipSource: ClipSource = {
      displayUrl,
      storageUrl: getPrimaryMediaStorageUrl(source.data),
      fileId: getPrimaryMediaFileId(source.data),
      fileName: source.data.uploads?.[0]?.fileName || `${source.data.title || 'video'}.mp4`,
    }

    const job = startVideoClipJob(clipSource, range)
    videoClipJobs.set(childNode.id, job)

    try {
      const file = await job.promise

      if (!nodes.value.some(node => node.id === childNode.id)) return

      await uploadNodeMedia(childNode.id, file)

      if (!nodes.value.some(node => node.id === childNode.id)) return

      patchNodeData(childNode.id, {
        status: 'success',
        clipRange: { ...range },
        clipSource: {
          nodeId: source.id,
          fileId: getPrimaryMediaFileId(source.data),
        },
        errorMessage: undefined,
      })
    } catch (error) {
      if (!nodes.value.some(node => node.id === childNode.id)) return
      patchNodeData(childNode.id, {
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

  /**
   * 应用项目
   */
  function applyProject(project: CanvasProject) {
    clearAllTaskPolling()
    projectId.value = project.id
    projectName.value = project.name
    selectedNodeId.value = null
    selectedNodeIds.value = new Set()
    multiSelectionActive.value = false
    nodes.value = (JSON.parse(JSON.stringify(project.nodes)) as AiFlowNode[]).map(node => ({
      ...node,
      data: normalizeNodeMediaData(node.data),
    }))
    edges.value = JSON.parse(JSON.stringify(project.edges)) as CanvasEdge[]
    pendingNodeCreates.clear()
    pendingNodeUpdates.clear()
    pendingNodeDeletes.clear()
    pendingEdgeCreates.clear()
    pendingEdgeUpdates.clear()
    pendingEdgeDeletes.clear()
    locallyRemovedNodeIds.clear()
    syncError.value = null
    touchSyncState()
  }

  /**
   * 加载项目
   */
  async function loadProject(id: string) {
    loading.value = true
    try {
      const { data } = await getCanvasDetail(id)
      applyProject(mapCanvasDetailToProject(data))
    } finally {
      loading.value = false
    }
  }

  /**
   * 保存当前项目
   */
  async function saveCurrentProject() {
    await flushSync()
  }

  function resetCanvas() {
    clearAllTaskPolling()
    nodes.value = []
    edges.value = []
    selectedNodeId.value = null
    selectedNodeIds.value = new Set()
    multiSelectionActive.value = false
    pendingNodeCreates.clear()
    pendingNodeUpdates.clear()
    pendingNodeDeletes.clear()
    pendingEdgeCreates.clear()
    pendingEdgeUpdates.clear()
    pendingEdgeDeletes.clear()
    locallyRemovedNodeIds.clear()
    syncError.value = null
    touchSyncState()
  }

  function syncNodePosition(id: string) {
    const node = nodes.value.find(n => n.id === id)
    if (!node) return
    trackNodeUpdate(node, mapNodePositionUpdate(node))
  }

  return {
    projectId,
    projectName,
    nodes,
    edges,
    loading,
    saving,
    generatingNodeId,
    generatingNodeIds,
    selectedNodeId,
    selectedNodeIds,
    multiSelectionActive,
    hasMultiSelection,
    syncError,
    hasPendingSync,
    activeNode,
    panelConfig,
    nodePresets,
    addNode,
    addConnectedNode,
    addDefaultNode,
    connect,
    removeUpstreamAttachment,
    splitMediaNode,
    splitAndUploadMediaNodes,
    clipAndUploadVideoNode,
    flushSync,
    markNodesRemoved,
    markEdgesRemoved,
    selectNode,
    toggleNodeSelection,
    setPrimarySelectedNode,
    setMultiSelectionActive,
    applyNodeSelectionChanges,
    clearSelection,
    isNodeGenerating,
    syncNodePosition,
    isNodeConnected,
    uploadNodeMedia,
    patchNodeData,
    updateActivePrompt,
    updateActiveAspectRatio,
    submitActiveNode,
    loadProject,
    saveCurrentProject,
    resetCanvas,
  }
})
