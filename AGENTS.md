# 协作约定

## 每次做完任务

1. 先从 `.agent/skills/` 挑对口的技能：拆提交看 `pr`，审代码看 `review`，体检看 `audit`，修 bug 看 `bug`。
2. **一个 feature 一个提交**。一次任务里有几个功能就拆几个提交；格式化、改名这类机械改动也单独放。
   **同一个 feature 的后续修补（措辞、样式、漏掉的边界、bug）amend 进那个提交**，不要追加新提交——除非它已经 push 过；那要改写历史，先问一句。
3. 提交前跑 `npm run typecheck` 和 `npm test`；动过页面或 route 再跑 `npm run build`。本项目没有 lint 脚本，别写 `npm run lint`。
4. 提交信息用中文 Conventional Commits，写清职责 / 依赖 / 风险 / 证明。
5. 推送前问一句，别自作主张 `git push`。

## 改动前先看

- 分层：`src/` 是与框架无关的核心（agent / tools / turn / store / plan / grade / derive / view / prompts），不许 import next 或 react；`app/api/` 只是它的 HTTP 外壳，业务判断别写进 route handler。
- 客户端不推导状态：页面吃的是 `src/view.ts` 的投影，客户端类型镜像在 `lib/view-types.ts`。改了投影形状，要同步这个镜像和 `src/export.ts` 的 Markdown 输出。
- 三条不变量：记录就是 agent 状态（回合开始把 `session.messages` 交给 agent，结束写回）；提问终止回合（题目工具返回 `terminate: true` 的占位结果，占位不落盘，`details === null` 是标记）；答案就是那次调用的 toolResult。
- 测试用 pi 自带的 faux provider 打真实 route handler，零 token、零网络；新行为补 `tests/*.test.ts`，用 `LH_DATA_DIR` 指到临时目录。
- 开发：`npm run dev`（http://127.0.0.1:4317）。配置走 `.env`（从 `.env.example` 复制，已被 git 忽略）；对话数据是 `data/sessions/*.json`，同样被忽略，删文件即删对话。
