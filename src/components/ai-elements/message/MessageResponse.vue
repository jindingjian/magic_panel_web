<script lang="ts">
let codeCopyPatchUsers = 0

async function writeClipboardText(text: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }

  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  textarea.setAttribute('readonly', '')
  document.body.appendChild(textarea)
  textarea.select()
  document.execCommand('copy')
  textarea.remove()
}

function getVisibleCodeText(container: ParentNode) {
  const lines = Array.from(
    container.querySelectorAll<HTMLElement>(
      '[data-stream-markdown="code-line"]',
    ),
  )

  if (lines.length > 0) {
    return lines.map(line => line.textContent ?? '').join('\n')
  }

  return (
    container.querySelector<HTMLElement>('pre code, code')?.textContent ?? ''
  )
}

function handleCodeCopyClick(event: MouseEvent) {
  const target = event.target
  if (!(target instanceof Element)) return

  const button = target.closest<HTMLButtonElement>(
    'button[data-stream-markdown="button"][labelkey="button.copy"]',
  )
  if (!button) return

  const codeBlock = button.closest<HTMLElement>(
    '[data-stream-markdown="code-block"]',
  )
  const modal = button.closest<HTMLElement>('[data-stream-markdown="modal"]')
  const codeContainer = codeBlock ?? modal?.querySelector<HTMLElement>(
    '[data-stream-markdown="code-block-content"]',
  )

  if (!codeContainer) return

  const code = getVisibleCodeText(codeContainer)
  if (!code) return

  void writeClipboardText(code)
}

function installCodeCopyPatch() {
  if (codeCopyPatchUsers === 0) {
    document.addEventListener('click', handleCodeCopyClick, true)
  }
  codeCopyPatchUsers += 1
}

function uninstallCodeCopyPatch() {
  codeCopyPatchUsers = Math.max(0, codeCopyPatchUsers - 1)
  if (codeCopyPatchUsers === 0) {
    document.removeEventListener('click', handleCodeCopyClick, true)
  }
}
</script>

<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'
import { computed, onBeforeUnmount, onMounted, useSlots } from 'vue'
import { Markdown } from 'vue-stream-markdown'
import 'vue-stream-markdown/index.css'
import 'vue-stream-markdown/theme.css'

interface Props {
  content?: string
  class?: HTMLAttributes['class']
}

const props = defineProps<Props>()

const slots = useSlots()

const slotContent = computed<string | undefined>(() => {
  const nodes = slots.default?.()
  if (!Array.isArray(nodes)) {
    return undefined
  }
  let text = ''
  for (const node of nodes) {
    if (typeof node.children === 'string')
      text += node.children
  }
  return text || undefined
})

const md = computed(() => (slotContent.value ?? props.content ?? '') as string)

function getThemeElement() {
  return document.querySelector<HTMLElement>('.dark') ?? document.body
}

onMounted(installCodeCopyPatch)
onBeforeUnmount(uninstallCodeCopyPatch)
</script>

<template>
  <Markdown
    :content="md"
    :is-dark="true"
    :theme-element="getThemeElement"
    :class="
      cn(
        'message-response size-full [&>*:first-child]:mt-0! [&>*:last-child]:mb-0!',
        props.class,
      )
    "
    v-bind="$attrs"
  />
</template>
