<script setup lang="ts">
import type {
  ChatCheckerResult,
  ChatExpertStep,
  ChatRunStep,
} from '@/types/chat'

defineProps<{
  runSteps?: ChatRunStep[]
  checkerResult?: ChatCheckerResult
  expertSteps?: ChatExpertStep[]
}>()
</script>

<template>
  <div
    v-if="(runSteps && runSteps.length) || checkerResult || (expertSteps && expertSteps.length)"
    class="space-y-2"
  >
    <div
      v-if="runSteps && runSteps.length"
      class="rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2.5"
    >
      <div class="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-white/42">
        运行步骤
      </div>
      <div class="space-y-1.5">
        <div
          v-for="step in runSteps"
          :key="step.id"
          class="flex items-center justify-between gap-3 text-xs text-white/76"
        >
          <span class="truncate">{{ step.name }}</span>
          <span class="shrink-0 text-white/42">
            {{ step.status === 'running' ? '进行中' : (step.durationMs ? `${step.durationMs}ms` : '完成') }}
          </span>
        </div>
      </div>
    </div>

    <div
      v-if="checkerResult"
      class="rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2.5 text-xs text-white/76"
    >
      <div class="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-white/42">
        质量检查
      </div>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>{{ checkerResult.passed ? '已通过' : '未通过' }}</span>
        <span v-if="typeof checkerResult.score === 'number'">分数 {{ checkerResult.score }}</span>
        <span v-if="typeof checkerResult.issueCount === 'number'">问题 {{ checkerResult.issueCount }}</span>
      </div>
    </div>

    <div
      v-if="expertSteps && expertSteps.length"
      class="rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2.5"
    >
      <div class="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-white/42">
        Expert 步骤
      </div>
      <div class="space-y-2">
        <div
          v-for="(step, index) in expertSteps"
          :key="`${step.summary}-${index}`"
          class="space-y-1"
        >
          <div class="text-xs font-medium text-white/82">{{ step.summary }}</div>
          <pre
            v-if="step.detail"
            class="overflow-x-auto whitespace-pre-wrap rounded-lg bg-black/20 px-2.5 py-2 text-[11px] leading-5 text-white/48"
          >{{ step.detail }}</pre>
        </div>
      </div>
    </div>
  </div>
</template>
