<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue'
import type { UpstreamNodeAttachment } from '@/types/canvas'
import { createPromptNodeReference, getPromptNodeReferences } from '@/utils/promptReferences'

const props = withDefaults(
  defineProps<{
    modelValue?: string
    attachments?: UpstreamNodeAttachment[]
    disabled?: boolean
  }>(),
  {
    modelValue: '',
    attachments: () => [],
    disabled: false,
  },
)

const emit = defineEmits<{
  'update:model-value': [value: string]
  'mention-query': [payload: { query: string; start: number; end: number } | null]
  keydown: [event: KeyboardEvent]
}>()

const editorRef = ref<HTMLDivElement | null>(null)
let lastEmittedValue = props.modelValue

function appendReferenceChip(
  root: HTMLElement,
  attachment: UpstreamNodeAttachment,
  token: string,
  labelText: string,
  start: number,
  end: number,
) {
  const chip = document.createElement('span')
  chip.contentEditable = 'false'
  chip.dataset.referenceToken = token
  chip.dataset.referenceStart = String(start)
  chip.dataset.referenceEnd = String(end)
  chip.className =
    'mx-0.5 inline-flex h-7 max-w-[150px] items-center gap-1.5 rounded-md bg-white/[0.09] px-2 align-middle text-sm text-zinc-300 ring-1 ring-white/10'

  if (attachment.kind === 'image' && attachment.url) {
    const image = document.createElement('img')
    image.src = attachment.url
    image.alt = ''
    image.className = 'size-4 shrink-0 rounded object-cover'
    chip.append(image)
  } else {
    const icon = document.createElement('span')
    icon.textContent = 'T'
    icon.className =
      'flex size-4 shrink-0 items-center justify-center rounded bg-white/10 text-[10px] font-semibold text-zinc-300'
    chip.append(icon)
  }

  const label = document.createElement('span')
  label.textContent = labelText
  label.className = 'truncate'
  chip.append(label)

  const remove = document.createElement('button')
  remove.type = 'button'
  remove.dataset.removeReferenceToken = token
  remove.dataset.referenceStart = String(start)
  remove.dataset.referenceEnd = String(end)
  remove.setAttribute('aria-label', `移除引用 ${label.textContent}`)
  remove.textContent = 'x'
  remove.className =
    'ml-0.5 flex size-4 shrink-0 items-center justify-center rounded text-[11px] text-zinc-500 hover:bg-white/10 hover:text-zinc-200'
  chip.append(remove)
  root.append(chip)
}

function renderContent(focusAtEnd = false) {
  const root = editorRef.value
  if (!root) return

  root.replaceChildren()
  const attachmentsById = new Map(props.attachments.map(attachment => [attachment.id, attachment]))
  const kindIndexes = {
    image: new Map<string, number>(),
    text: new Map<string, number>(),
  }
  let cursor = 0

  for (const reference of getPromptNodeReferences(props.modelValue)) {
    root.append(document.createTextNode(props.modelValue.slice(cursor, reference.start)))
    const attachment = attachmentsById.get(reference.nodeId)
    if (!attachment || attachment.kind === 'video') {
      root.append(document.createTextNode(reference.token))
      cursor = reference.end
      continue
    }

    const indexes = kindIndexes[attachment.kind]
    if (!indexes.has(attachment.id)) indexes.set(attachment.id, indexes.size + 1)
    const prefix = attachment.kind === 'image' ? 'Image' : 'Text'
    appendReferenceChip(
      root,
      attachment,
      reference.token,
      `${prefix} ${indexes.get(attachment.id)}`,
      reference.start,
      reference.end,
    )
    cursor = reference.end
  }
  root.append(document.createTextNode(props.modelValue.slice(cursor)))

  if (focusAtEnd) {
    nextTick(() => {
      root.focus()
      const selection = window.getSelection()
      const range = document.createRange()
      range.selectNodeContents(root)
      range.collapse(false)
      selection?.removeAllRanges()
      selection?.addRange(range)
    })
  }
}

function serializeNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  if (!(node instanceof HTMLElement)) return ''
  if (node.dataset.referenceToken) return node.dataset.referenceToken
  if (node.tagName === 'BR') return '\n'

  const value = [...node.childNodes].map(serializeNode).join('')
  if ((node.tagName === 'DIV' || node.tagName === 'P') && node.nextSibling) return `${value}\n`
  return value
}

function serializedPrompt() {
  const root = editorRef.value
  if (!root) return ''
  return [...root.childNodes].map(serializeNode).join('').replace(/\u00a0/g, ' ').trimEnd()
}

function plainTextBeforeCaret() {
  const root = editorRef.value
  const selection = window.getSelection()
  if (!root || !selection?.rangeCount || !selection.focusNode || !root.contains(selection.focusNode)) {
    return serializedPrompt()
  }

  const range = document.createRange()
  range.setStart(root, 0)
  range.setEnd(selection.focusNode, selection.focusOffset)
  const fragment = range.cloneContents()
  const container = document.createElement('div')
  container.append(fragment)
  return [...container.childNodes].map(serializeNode).join('').replace(/\u00a0/g, ' ')
}

function emitMentionQuery(value: string) {
  const beforeCaret = plainTextBeforeCaret()
  const match = beforeCaret.match(/(?:^|\s)@([^\s@]*)$/)
  if (!match) {
    emit('mention-query', null)
    return
  }
  emit('mention-query', {
    query: match[1] ?? '',
    start: beforeCaret.length - (match[1]?.length ?? 0) - 1,
    end: beforeCaret.length,
  })
}

function onInput() {
  const value = serializedPrompt()
  lastEmittedValue = value
  emit('update:model-value', value)
  emitMentionQuery(value)
}

function onClick(event: MouseEvent) {
  const target = event.target as HTMLElement | null
  const remove = target?.closest<HTMLElement>('[data-remove-reference-token]')
  const start = Number(remove?.dataset.referenceStart)
  const end = Number(remove?.dataset.referenceEnd)
  if (!remove || !Number.isInteger(start) || !Number.isInteger(end)) return
  event.preventDefault()
  event.stopPropagation()
  const nextValue = `${props.modelValue.slice(0, start)}${props.modelValue.slice(end)}`
  lastEmittedValue = nextValue
  emit('update:model-value', nextValue)
  nextTick(() => renderContent(true))
}

function onKeydown(event: KeyboardEvent) {
  emit('keydown', event)
}

function replaceTextRange(start: number, end: number, replacement = '') {
  const nextValue = `${props.modelValue.slice(0, start)}${replacement}${props.modelValue.slice(end)}`
  lastEmittedValue = nextValue
  emit('update:model-value', nextValue)
  nextTick(() => renderContent(true))
}

function insertReference(start: number, end: number, nodeId: string) {
  replaceTextRange(start, end, createPromptNodeReference(nodeId))
}

function focus() {
  editorRef.value?.focus()
}

defineExpose({ focus, replaceTextRange, insertReference })

onMounted(() => renderContent())

watch(
  () => props.attachments.map(attachment => `${attachment.id}:${attachment.title}:${attachment.url ?? ''}`).join('|'),
  () => renderContent(document.activeElement === editorRef.value),
)

watch(
  () => props.modelValue,
  value => {
    if (value === lastEmittedValue && document.activeElement === editorRef.value) return
    lastEmittedValue = value
    renderContent()
  },
)
</script>

<template>
  <div
    ref="editorRef"
    class="ui-scrollbar min-h-[88px] w-full overflow-y-auto whitespace-pre-wrap break-words border-0 bg-transparent px-3.5 pb-2 text-[13px] leading-7 text-zinc-200 outline-none empty:before:pointer-events-none empty:before:text-zinc-600 empty:before:content-[attr(data-placeholder)]"
    :contenteditable="!disabled"
    :data-placeholder="'描述任何你想要生成的内容，按 @ 引用节点'"
    role="textbox"
    aria-multiline="true"
    @click="onClick"
    @input="onInput"
    @keydown="onKeydown"
  />
</template>
