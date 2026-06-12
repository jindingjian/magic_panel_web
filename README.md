# Infinite Canvas

基于 Vue Flow 的无限画布 AI 工作流编辑器。

## 技术栈

- **Vue 3** + **TypeScript**
- **Pinia** — 画布与项目状态
- **Vue Router** — 项目列表 / 画布路由
- **Axios** — HTTP 请求（支持本地 mock）
- **Tailwind CSS v4** — 样式
- **@vue-flow** — 无限画布与节点连线

## 开发

```bash
npm install
npm run dev
```

访问 http://localhost:5173

## 脚本

| 命令 | 说明 |
|------|------|
| `npm run dev` | 开发服务器 |
| `npm run build` | 类型检查 + 生产构建 |
| `npm run typecheck` | 仅 TypeScript 检查 |
| `npm run preview` | 预览构建产物 |

## 路由

- `/` — 项目列表
- `/canvas/:projectId` — 无限画布编辑页

## API

默认 `VITE_API_BASE_URL=/api`，可在 `.env` 中修改。

无后端时自动降级为本地 mock（生成接口、项目列表等）。对接后端时实现：

- `GET /api/projects`
- `GET /api/projects/:id`
- `PUT /api/projects/:id`
- `POST /api/generate`

## 目录结构

```
src/
  api/           # Axios 实例与接口
  components/    # 画布相关组件
  composables/   # 组合式函数
  constants/     # 节点预设、面板配置
  router/        # 路由
  stores/        # Pinia stores
  styles/        # Tailwind 全局样式
  types/         # TypeScript 类型
  views/         # 页面视图
```
