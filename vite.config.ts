import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/chat-api': {
        target: 'http://10.18.10.22:9909',
        changeOrigin: true,
        rewrite: path => path.replace(/^\/chat-api/, ''),
      },
      '/api': {
        target: 'http://10.18.10.17:9909',
        changeOrigin: true,
      },
      '/files': {
        target: 'http://10.18.10.17:9909',
        changeOrigin: true,
      },
    },
  },
})
