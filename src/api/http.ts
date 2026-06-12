import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios'

export interface ApiErrorBody {
  message?: string
  msg?: string
  code?: number | string
}

const http = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  timeout: 30_000,
  headers: {
    'Content-Type': 'application/json',
  },
})

http.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = localStorage.getItem('access_token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  if (config.data instanceof FormData) {
    config.headers.delete('Content-Type')
  }
  return config
})

http.interceptors.response.use(
  response => {
    const body = response.data as ApiErrorBody & { data?: unknown }
    if (
      body &&
      typeof body === 'object' &&
      'code' in body &&
      'data' in body &&
      typeof body.code === 'number'
    ) {
      if (body.code !== 0) {
        return Promise.reject(new Error(body.msg ?? body.message ?? '请求失败'))
      }
      response.data = body.data
    }
    return response
  },
  (error: AxiosError<ApiErrorBody>) => {
    const data = error.response?.data
    const message = data?.msg ?? data?.message ?? error.message ?? '请求失败'
    return Promise.reject(new Error(message))
  },
)

export default http
