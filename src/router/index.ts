import { createRouter, createWebHistory } from 'vue-router'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'home',
      component: () => import('@/views/HomeView.vue'),
      meta: { title: '项目列表' },
    },
    {
      path: '/canvas/:projectId?',
      name: 'canvas',
      component: () => import('@/views/CanvasView.vue'),
      meta: { title: '无限画布' },
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/',
    },
  ],
})

router.afterEach(to => {
  const title = (to.meta.title as string | undefined) ?? '无限画布'
  document.title = `${title} · Infinite Canvas`
})

export default router
