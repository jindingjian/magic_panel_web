<template>
  <div class="flex min-h-full flex-col items-center justify-center px-6 py-16">
    <header class="mb-12 text-center">
      <h1 class="text-3xl font-bold tracking-tight text-text">
        无限画布
      </h1>
      <p class="mt-2 text-text-muted">
        AI 工作流节点编辑器 · Vue 3 + Pinia + Vue Router
      </p>
    </header>

    <div
      v-if="projectStore.loading"
      class="text-sm text-text-dim"
    >
      加载项目中…
    </div>

    <ul
      v-else
      class="grid w-full max-w-lg gap-3"
    >
      <li
        v-for="project in projectStore.projects"
        :key="project.id"
      >
        <RouterLink
          :to="{ name: 'canvas', params: { projectId: project.id } }"
          class="group flex items-center justify-between rounded-xl border border-border bg-surface px-5 py-4 transition hover:border-accent hover:shadow-lg hover:shadow-black/20"
        >
          <div>
            <span class="font-semibold text-text group-hover:text-accent-soft">
              {{ project.name }}
            </span>
            <p class="mt-1 font-mono text-xs text-text-dim">
              {{ project.id }}
            </p>
          </div>
          <span class="text-text-dim transition group-hover:text-accent">→</span>
        </RouterLink>
      </li>
    </ul>

  </div>
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import { useProjectStore } from '@/stores/project'

const projectStore = useProjectStore()

onMounted(() => {
  projectStore.fetchProjects()
})
</script>
