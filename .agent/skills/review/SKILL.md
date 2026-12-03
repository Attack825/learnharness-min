---
name: review
description: 评审一段代码或一个 diff，指出会影响正确性和维护性的问题，并给出具体改法。当用户说"review 一下、看看这个 PR、帮我评审、提交前过一遍、这段代码有问题吗"时使用。
---

# 代码评审

目标：让作者看完就知道该改哪几行。评审给意见，不直接重写代码。

## 流程

1. 拿到范围：`git diff`、`git diff main...HEAD`、某个 PR，或指定文件。
2. 先看整体：这次改动在解决什么，职责是否单一。
3. 再逐处看，只挑真正有影响的：

   - 逻辑与边界：空 messages、题目没作答、SSE 断线、并发回合（`isBusy` → 409）、超长上下文报错
   - 分层：`src/` 里出现 `next`/`react` 的 import；业务判断漏进 route handler；客户端自己推导 phase 或 pending
   - 契约：题目工具的参数名、`terminate: true` 的占位结果有没有落盘、答案有没有构造成 toolResult 追加
   - 投影：改了 `src/view.ts` 却没同步 `lib/view-types.ts` 和 `src/export.ts`
   - 测试：新行为有没有覆盖（`tests/*.test.ts`，faux provider，零 token）
   - 可读性：命名、重复、藏在代码里的假设
4. 每条写清 `文件:行` + 问题 + 建议改法，建议要能直接照着做。

## 输出

下面的条目是假想问题，只示范写法；行号用真实位置。

```markdown
## 评审：<范围>

**阻塞**
- `src/tools.ts:NN` 题目工具失败时返回了普通文本结果，不是 `terminate` 占位，回合会继续跑下去。建议沿用其它题目工具的占位返回。

**建议**
- `components/thread.tsx:NN` 判定文案按 `verdict.kind` 判断，但新增的分支没处理，会渲染成空白。

**总评**：方向对，改掉阻塞项就能合。
```

没有严重问题就直接说"可以合"，不用凑数。用户明确要求改代码时再动手。
