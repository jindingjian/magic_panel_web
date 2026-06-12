import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getCanvasList } from '@/api/canvas'
import type { CanvasProject } from '@/types/canvas'

export const useProjectStore = defineStore('project', () => {
  const projects = ref<CanvasProject[]>([])
  const loading = ref(false)

  async function fetchProjects(ownerId?: string) {
    loading.value = true
    try {
      const { data: apiList } = await getCanvasList(ownerId)
      const list: CanvasProject[] = apiList.map((item) => ({
        id: item.id,
        name: item.title,
        updatedAt: item.updated_at,
        nodes: [],
        edges: [],
      }))
      projects.value = list
    } catch (e) {
      console.error('Failed to fetch projects', e)
    } finally {
      loading.value = false
    }
  }

  return {
    projects,
    loading,
    fetchProjects,
  }
})
