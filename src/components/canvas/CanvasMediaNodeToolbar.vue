<template>
  <NodeToolbar
    :node-id="nodeId"
    :position="Position.Top"
    :offset="22"
    align="center"
    class="nodrag nopan nowheel flex h-11 w-[360px] items-center rounded-[22px] border border-zinc-700/70 bg-[#222225]/95 px-3 text-zinc-200 shadow-xl shadow-black/40 backdrop-blur-sm"
    @mousedown.stop
    @pointerdown.stop
    @click.stop
    @wheel.stop
  >
    <div class="flex w-full items-center justify-between">
      <div class="flex items-center gap-3">
        <DropdownMenu v-if="kind === 'image'">
          <DropdownMenuTrigger as-child>
            <button
              type="button"
              class="nodrag nopan nowheel inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-100 transition-colors hover:bg-zinc-700/70 hover:text-zinc-50 focus-visible:bg-zinc-700/70 focus-visible:outline-none"
              title="快速切分"
              aria-label="快速切分"
              @mousedown.stop
              @pointerdown.stop
              @click.stop
            >
              <Crop class="h-5 w-5" :stroke-width="1.8" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="bottom"
            align="center"
            :side-offset="12"
            class="nodrag nopan nowheel min-w-[112px] border-zinc-700 bg-zinc-900/95 p-1 text-zinc-200 shadow-xl shadow-black/40 backdrop-blur-sm"
          >
            <DropdownMenuLabel class="px-2 py-1.5 text-xs font-medium text-zinc-400">
              快速切分
            </DropdownMenuLabel>
            <DropdownMenuItem
              v-for="size in splitOptions"
              :key="size"
              class="nodrag nopan nowheel cursor-pointer rounded-md px-2 py-1.5 text-xs text-zinc-200 focus:bg-zinc-800 focus:text-zinc-50"
              @select="emit('split', size)"
            >
              {{ size }}X{{ size }}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <button
          v-if="kind === 'video'"
          type="button"
          class="nodrag nopan nowheel inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors focus-visible:outline-none"
          :class="clipEnabled
            ? clipActive
              ? 'bg-zinc-700/80 text-zinc-50'
              : 'text-zinc-100 hover:bg-zinc-700/70 hover:text-zinc-50 focus-visible:bg-zinc-700/70'
            : 'text-zinc-300/45'"
          :title="clipEnabled ? (clipActive ? '退出剪辑' : '剪辑') : clipDisabledReason"
          aria-label="剪辑"
          :disabled="!clipEnabled"
          @mousedown.stop
          @pointerdown.stop
          @click.stop="emit('clip')"
        >
          <Scissors class="h-5 w-5" :stroke-width="1.8" />
        </button>

        <span
          v-for="tool in leadingPlaceholders"
          :key="tool.label"
          class="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-300/45"
          :title="tool.label"
          aria-hidden="true"
        >
          <component :is="tool.icon" class="h-5 w-5" :stroke-width="1.8" />
        </span>
      </div>

      <div class="flex items-center gap-3">
        <span
          class="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-300/45"
          title="更多工具暂未开放"
          aria-hidden="true"
        >
          <MoreHorizontal class="h-5 w-5" :stroke-width="1.8" />
        </span>
        <span class="relative h-6 w-px bg-zinc-600/80" aria-hidden="true">
          <span class="absolute -top-3 left-1/2 size-2.5 -translate-x-1/2 rounded-full bg-sky-500" />
        </span>
        <span
          v-for="tool in trailingPlaceholders"
          :key="tool.label"
          class="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-300/45"
          :title="tool.label"
          aria-hidden="true"
        >
          <component :is="tool.icon" class="h-5 w-5" :stroke-width="1.8" />
        </span>
      </div>
    </div>
  </NodeToolbar>
</template>

<script setup lang="ts">
import type { Component } from 'vue'
import { Position } from '@vue-flow/core'
import { NodeToolbar } from '@vue-flow/node-toolbar'
import {
  Box,
  Crop,
  Download,
  FolderPlus,
  Maximize2,
  MoreHorizontal,
  Scissors,
  Sparkles,
  WandSparkles,
} from 'lucide-vue-next'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { MediaSplitGridSize, NodeKind } from '@/types/canvas'

defineProps<{
  nodeId: string
  kind: NodeKind
  clipEnabled?: boolean
  clipActive?: boolean
  clipDisabledReason?: string
}>()

const emit = defineEmits<{
  split: [size: MediaSplitGridSize]
  clip: []
}>()

const splitOptions = [2, 3, 4] as const

const leadingPlaceholders: Array<{ label: string; icon: Component }> = [
  { label: '后续工具暂未开放', icon: Box },
  { label: '后续工具暂未开放', icon: WandSparkles },
  { label: '后续工具暂未开放', icon: Sparkles },
]

const trailingPlaceholders: Array<{ label: string; icon: Component }> = [
  { label: '后续工具暂未开放', icon: FolderPlus },
  { label: '后续工具暂未开放', icon: Download },
  { label: '后续工具暂未开放', icon: Maximize2 },
]
</script>
