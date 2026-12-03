import type { Session, Verdict } from "./types.ts";
import { repairLatexControls } from "./latex-repair.ts";
import { projectSession, type QuestionEntry } from "./view.ts";

/**
 * A conversation as a readable document.
 *
 * The projection is the same one the page renders (view.ts), so an exported
 * file can never disagree with what the learner saw: same ordering, same
 * lettered option order, same verdicts.
 */

const PHASE_LABEL: Record<string, string> = { probe: "探针", plan: "计划", teach: "教学" };

function stamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) +
    " " + pad(date.getHours()) + ":" + pad(date.getMinutes())
  );
}

function verdictLine(answered: Verdict): string {
  if (answered.kind === "choice") {
    if (answered.dontKnow) return "**判定**：选择了「我不知道」";
    return answered.correct ? "**判定**：✓ 正确" : "**判定**：✗ 错误";
  }
  return "**判定**：复述题，由老师判定";
}

function questionBlock(entry: QuestionEntry): string {
  const out: string[] = [];
  const type = entry.args.type;
  const kind =
    entry.toolName === "short_answer"
      ? "简答"
      : type === "predict"
        ? "预测"
        : type === "check"
          ? "检查"
          : entry.toolName === "ask_user_question"
            ? "提问"
            : "探针";

  out.push("### " + kind);
  out.push("");
  if (entry.args.question) out.push(entry.args.question.trim());
  out.push("");
  if (entry.args.details) {
    out.push("> " + entry.args.details.trim().replace(/\n/g, "\n> "));
    out.push("");
  }

  const options = entry.options ?? [];
  if (options.length) {
    options.forEach((option, index) => {
      out.push("- **" + ((entry.letters ?? [])[index] ?? String(index + 1)) + ".** " + option.label.trim());
    });
    out.push("");
  }

  const answered = entry.answered;
  if (!answered) {
    out.push("*（未回答）*");
    out.push("");
    return out.join("\n");
  }

  if (answered.kind === "choice") {
    const picked = answered.dontKnow
      ? "（我不知道）"
      : answered.values
          .map((value) => {
            const index = options.findIndex((o) => o.value === value);
            const letter = (entry.letters ?? [])[index] ?? String(index + 1);
            const label = options.find((o) => o.value === value)?.label ?? value;
            return letter + ". " + label.trim();
          })
          .join("、");
    out.push("**你的回答**：" + picked);
    out.push("");
    out.push(verdictLine(answered));
    out.push("");
    if (answered.correctAnswer) {
      const index = options.findIndex((o) => o.value === answered.correctAnswer);
      const label = options.find((o) => o.value === answered.correctAnswer)?.label ?? answered.correctAnswer;
      out.push(("**正确答案**：" + ((entry.letters ?? [])[index] ?? "") + " " + String(label)).trim());
      out.push("");
    }
    if (answered.explanation) {
      out.push("**解释**：");
      out.push("");
      out.push(answered.explanation.trim());
      out.push("");
    }
    if (typeof answered.confidence === "number") {
      out.push("**信心**：" + answered.confidence + "/100");
      out.push("");
    }
    if (answered.thinking) {
      out.push("**当时的思路**：" + answered.thinking.trim());
      out.push("");
    }
    if (answered.thinkingWhileReading) {
      out.push("**读的时候在想**：" + answered.thinkingWhileReading.trim());
      out.push("");
    }
  } else if (answered.kind === "free") {
    out.push("**你的回答**：");
    out.push("");
    out.push(answered.text.trim());
    out.push("");
    out.push(verdictLine(answered));
    out.push("");
    if (answered.correctAnswer) {
      out.push(entry.toolName === "short_answer" ? "**参考答案**：" : "**承诺答案**：");
      out.push("");
      out.push(answered.correctAnswer.trim());
      out.push("");
    }
    if (answered.mustInclude?.length) {
      out.push("**一个正确的压缩必须包含**：");
      out.push("");
      for (const piece of answered.mustInclude) out.push("- " + piece);
      out.push("");
    }
    if (answered.thinking) {
      out.push("**当时的思路**：" + answered.thinking.trim());
      out.push("");
    }
  } else if (answered.kind === "open") {
    out.push("**你的回答**：" + answered.text.trim());
    out.push("");
  }

  return out.join("\n");
}

export function toMarkdown(session: Session): string {
  const view = projectSession(session);
  const out: string[] = [];

  out.push("# " + session.goal);
  out.push("");
  out.push("- 开始：" + stamp(session.createdAt));
  out.push("- 最后更新：" + stamp(session.updatedAt));
  out.push("- 阶段：" + (PHASE_LABEL[view.phase] ?? view.phase));
  out.push("- 对话 id：" + session.id);
  out.push("");
  out.push("---");
  out.push("");

  // `pending` is the only unanswered question the learner can see; an errored
  // call keeps a result but no verdict, and the page hides it. The export must
  // hide it too, or the file shows questions that never happened.
  const pendingId = view.pending?.toolCallId;

  for (const entry of view.entries) {
    if (entry.kind === "user") {
      out.push("## 你");
      out.push("");
      out.push(entry.text.trim());
      out.push("");
    } else if (entry.kind === "assistant") {
      out.push(entry.text.trim());
      out.push("");
    } else if (entry.kind === "plan") {
      out.push("## 路线图");
      out.push("");
      out.push("```mermaid");
      out.push(entry.mermaid.trim());
      out.push("```");
      out.push("");
    } else {
      if (!entry.answered && entry.toolCallId !== pendingId) continue;
      out.push(questionBlock(entry));
    }
  }

  out.push("---");
  out.push("");
  out.push("*由 learnharness-min 导出*");
  out.push("");

  // Same repair the page applies, so the exported file reads like the screen.
  return repairLatexControls(out.join("\n")).replace(/\n{4,}/g, "\n\n\n");
}

/** A filename that survives every OS: goal slug + date, never empty. */
export function exportFilename(session: Session, ext: string): string {
  const slug = session.goal
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 60);
  const date = session.createdAt.slice(0, 10);
  return (slug || session.id.slice(0, 8)) + "-" + date + "." + ext;
}
