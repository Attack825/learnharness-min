# learnharness-min

一个目标学习工具的最小复刻：测边界 → 出计划 → 一轮一轮教与验。

它不是"AI 出题机"。效果来自一个节奏：**教一步 → 验一步**，每一道题之间都夹着一整轮讲解。这个节奏没了，它就退化成题库。

## 跑起来

```bash
npm install
# 填 .env（已从 .env.example 复制好）：至少一个 key
npm run dev
```

打开 http://127.0.0.1:4317 。

`.env` 里三行就够：

```
LH_PROVIDER=deepseek
LH_MODEL=deepseek-v4-pro
DEEPSEEK_API_KEY=sk-...
```

`DEEPSEEK_API_KEY` 也可以换成 `LH_API_KEY`（对所有 provider 都生效）。启动日志会告诉你 key 有没有被看到。

**失败一定会说话。** 模型调用失败时页面会显示具体原因，你输入的那句话会留在输入框里，记录里也不会留一条空回复。

## 技术栈（与原项目一致）

Next 16 (App Router) · React 19 · Tailwind v4 · shadcn/ui (new-york, neutral) · radix-ui ·
streamdown + @streamdown/math + @streamdown/cjk（markdown/公式/CJK 断行）· lucide-react · mermaid

后端仍是框架无关的纯 TypeScript（`src/`），Next 的 route handlers 只是它的 HTTP 外壳。这条边界让核心逻辑可以被 `node --test` 直接驱动。

## 三条不变量

1. **记录就是 agent 状态。** `session.messages` 就是 pi 的消息数组；回合开始 `agent.state.messages = session.messages`，回合结束写回。
2. **提问终止回合。** 题目工具返回 `terminate: true` 的占位结果；占位结果从不落盘（`details === null` 是标记），所以"等待作答"的唯一真相是"有调用、无结果"。
3. **答案就是那次调用的结果。** 用户提交答案时，服务端把它构造成原生 toolResult 追加，下一个回合 agent 就"看见"问题被回答了。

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
tests/                faux provider 驱动的端到端测试，零 token
```

## 导出

对话列表的每一行，hover 出现三个按钮：**导出 Markdown**（可读文档）、**导出 JSON**（原始记录）、**删除**。

```
GET /api/sessions/<id>/export?format=md|json
```

Markdown 用的是页面的同一份投影（view.ts），所以文件不可能和屏幕上的内容不一致：题目顺序、字母、判定、解释、当时的思路、路线图，全在里面。JSON 是原始记录（messages + plan），可以拿去另作处理。

## 数据

一个对话一个 JSON：`data/sessions/<id>.json`，外加 `data/sessions/active.json` 记住当前是哪个。列表从目录派生——删掉文件就是删掉对话。

## 测试

```bash
npm test
```

25 个用例，全部由 pi 自带的 faux provider 驱动（零 token、零网络）：计划解析、判分、完整回合链、ask 契约、路由处理器（增删切换、投影、409、SSE）。

## 已知缺口

- quiz 只支持单选（原项目支持多选）。
- 没有 research / PDF / demo / 视觉工具。
- 没有跨对话记忆（原项目的 `list_sessions` / `list_propositions`）。
- 没有上下文压缩，超长会如实报错。
