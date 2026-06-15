import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from '@/App.vue'
import router from '@/router'
import { disablePageZoom } from '@/utils/disablePageZoom'
import '@/styles/main.css'
import '@/assets/chat-markdown.css'

import '@vue-flow/core/dist/style.css'
import '@vue-flow/core/dist/theme-default.css'
import '@vue-flow/controls/dist/style.css'
import '@vue-flow/minimap/dist/style.css'

disablePageZoom()

const app = createApp(App)

app.use(createPinia())
app.use(router)
app.mount('#app')
