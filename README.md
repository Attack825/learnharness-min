# learnharness-min

复刻 learnharness 的核心节奏：测边界 → 出计划 → 一轮一轮教与验。

## 跑起来

```bash
npm install
cp .env.example .env   # 至少填一个 key
npm run dev
```

打开 http://127.0.0.1:4317。

`.env` 里三行就够：

```
LH_PROVIDER=deepseek
LH_MODEL=deepseek-v4-pro
DEEPSEEK_API_KEY=sk-...
```

## 目录

```
app/
  page.tsx            页面入口
  layout.tsx          根布局（主题、KaTeX 样式）
  globals.css         Tailwind v4 + 原项目的暗色色板
  api/session/        GET 当前对话（投影）
  api/sessions/       GET 列表 / POST 新建 / [id] 删除 / [id]/select 切换
  api/chat/           POST 一次输入事件 → 一个回合
  api/stream/         GET SSE（进度，不是真相）
components/
  app.tsx             客户端状态机与布局
  session-nav.tsx     对话列表
  thread.tsx          对话流
  question-card.tsx   题目卡（选择/复述/ask）
  plan-panel.tsx      右侧进度面板
  composer.tsx        输入框
  markdown.tsx        streamdown 配置 + mermaid 图渲染
  ui/                 shadcn 组件（button/input/textarea/badge/separator/collapsible）
src/                  后端核心：agent / tools / turn / store / plan / grade / derive / view / prompts
tests/                npm test：faux provider 驱动的端到端测试，零 token
```

## 已知缺口

- quiz 只支持单选（原项目支持多选）。
- 没有 research、PDF、demo、视觉工具。
- 没有跨对话记忆（原项目的 `list_sessions`、`list_propositions`）。
- 没有上下文压缩，超长会如实报错。
