"use client";

import { useState } from "react";

import { Markdown } from "@/components/markdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { QuestionEntry, Verdict } from "@/lib/view-types";

export type Answer =
  | {
      kind: "choice";
      values: string[];
      letters?: string[];
      dontKnow?: boolean;
      confidence?: number;
      thinking?: string;
      thinkingWhileReading?: string;
    }
  | {
      kind: "free";
      text: string;
      thinking?: string;
      thinkingWhileReading?: string;
    };

function optionLabel(entry: QuestionEntry, value: string): string {
  return (entry.args.options ?? []).find((o) => o.value === value)?.label ?? value;
}

function VerdictLine({ answered }: { answered: Verdict }) {
  if (answered.kind === "choice") {
    if (answered.dontKnow) return <p className="text-sm text-muted-foreground">— 你选了我不知道</p>;
    return answered.correct ? (
      <p className="text-sm font-medium text-[var(--lh-success)]">✓ 对</p>
    ) : (
      <p className="text-sm font-medium text-[var(--lh-error)]">✗ 不对</p>
    );
  }
  return <p className="text-sm text-muted-foreground">— 已提交，由老师判定</p>;
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mt-3 border-t pt-3">
      <div className="mb-1 text-[11px] tracking-wide text-muted-foreground uppercase">{label}</div>
      <div className="text-[15px]">{children}</div>
    </div>
  );
}

/** An answered card: the verdict, what was chosen, and the committed answer. */
function AnsweredCard({
  entry,
  onRewind,
}: {
  entry: QuestionEntry;
  onRewind?: (toolCallId: string) => void;
}) {
  const answered = entry.answered as Verdict;
  return (
    <div className="rounded-xl border bg-card p-4 shadow-xs">
      <div className="flex items-start justify-between gap-2">
        <Header entry={entry} />
        {onRewind && (
          <button
            type="button"
            onClick={() => onRewind(entry.toolCallId)}
            title="撤销这次作答，回到这道题刚出完的时候"
            className="shrink-0 text-[11px] whitespace-nowrap text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          >
            选错了？撤销
          </button>
        )}
      </div>
      <div className="mb-2">
        <Markdown>{entry.args.question ?? ""}</Markdown>
      </div>
      <VerdictLine answered={answered} />

      {answered.kind === "choice" && (
        <>
          <Section label="你选的">
            {answered.dontKnow
              ? "（跳过）"
              : answered.values.map((v) => optionLabel(entry, v)).join("、")}
          </Section>
          {answered.explanation && (
            <Section label="为什么">
              <Markdown>{answered.explanation}</Markdown>
            </Section>
          )}
          <Section label="正确答案">{optionLabel(entry, answered.correctAnswer)}</Section>
          {answered.thinking && (
            <blockquote className="mt-3 border-l-2 pl-3 text-sm text-muted-foreground">
              你的思路：{answered.thinking}
            </blockquote>
          )}
          {answered.thinkingWhileReading && (
            <blockquote className="mt-2 border-l-2 pl-3 text-sm text-muted-foreground">
              读的时候在想：{answered.thinkingWhileReading}
            </blockquote>
          )}
          {typeof answered.confidence === "number" && (
            <p className="mt-2 text-sm text-muted-foreground">信心：{answered.confidence}/100</p>
          )}
        </>
      )}

      {answered.kind === "free" && (
        <>
          <Section label="你的回答">{answered.text}</Section>
          <Section label={entry.toolName === "short_answer" ? "参考答案" : "承诺答案"}>
            <Markdown>{answered.correctAnswer}</Markdown>
          </Section>
          {answered.mustInclude?.length ? (
            <Section label="一个正确的压缩必须包含">
              <ul className="list-disc pl-5">
                {answered.mustInclude.map((piece) => (
                  <li key={piece}>{piece}</li>
                ))}
              </ul>
            </Section>
          ) : null}
          {answered.thinking && (
            <blockquote className="mt-3 border-l-2 pl-3 text-sm text-muted-foreground">
              你的思路：{answered.thinking}
            </blockquote>
          )}
          {answered.thinkingWhileReading && (
            <blockquote className="mt-2 border-l-2 pl-3 text-sm text-muted-foreground">
              读的时候在想：{answered.thinkingWhileReading}
            </blockquote>
          )}
        </>
      )}

      {answered.kind === "open" && <Section label="你的回答">{answered.text}</Section>}
    </div>
  );
}

function Header({ entry }: { entry: QuestionEntry }) {
  const type = entry.args.type;
  // (the undo control lives beside this header, in the answered card)
  const isShortAnswer = entry.toolName === "short_answer";
  const label = isShortAnswer ? "简答" : type === "predict" ? "预测一下" : type === "check" ? "检查理解" : "探针";
  const mode = isShortAnswer || entry.toolName === "explain" || entry.toolName === "recall" ? "用自己的话" : "单选";
  return (
    <div className="mb-2 flex items-center gap-2 text-[11px] tracking-wide text-muted-foreground uppercase">
      <Badge variant={type === "predict" ? "predict" : type === "check" ? "check" : "default"}>
        {label}
      </Badge>
      <span>{mode}</span>
    </div>
  );
}

/** An open card: the learner answers here. */
export function QuestionCard({
  entry,
  disabled,
  onSubmit,
}: {
  entry: QuestionEntry;
  disabled: boolean;
  onSubmit: (answer: Answer) => void;
}) {
  const isGraded = entry.toolName === "probe" || entry.toolName === "quiz";
  const isShortAnswer = entry.toolName === "short_answer";
  const options = entry.options ?? [];
  const isCheck = entry.args.type === "check";
  const multi = entry.args.multiSelect === true;

  const [picked, setPicked] = useState<string[]>([]);
  const [other, setOther] = useState("");
  const [thinking, setThinking] = useState("");
  const [reading, setReading] = useState("");
  const [confidence, setConfidence] = useState(50);
  const [confidenceTouched, setConfidenceTouched] = useState(false);

  const typed = other.trim();
  const chosen = multi ? [...picked, ...(typed ? [typed] : [])] : typed ? [typed] : picked;
  const canSubmit = chosen.length > 0 && !disabled;

  const toggle = (value: string) => {
    if (multi) {
      setPicked((prev) => (prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]));
      return;
    }
    setPicked([value]);
    setOther("");
  };

  const submitChoice = (dontKnow = false) => {
    const values = dontKnow ? [] : picked;
    const letters = values.map((v) => {
      const index = options.findIndex((o) => o.value === v);
      return (entry.letters ?? [])[index] ?? String(index + 1);
    });
    onSubmit({
      kind: "choice",
      values,
      ...(letters.length ? { letters } : {}),
      ...(dontKnow ? { dontKnow: true } : {}),
      ...(thinking.trim() ? { thinking: thinking.trim() } : {}),
      ...(isCheck && reading.trim() ? { thinkingWhileReading: reading.trim() } : {}),
      ...(confidenceTouched && !dontKnow ? { confidence } : {}),
    });
  };

  const submitFree = () => {
    const text = chosen.join("、");
    if (!text) return;
    onSubmit({
      kind: "free",
      text,
      ...(thinking.trim() ? { thinking: thinking.trim() } : {}),
      ...(isCheck && reading.trim() ? { thinkingWhileReading: reading.trim() } : {}),
    });
  };

  return (
    <div className={cn("rounded-xl border bg-card p-4 shadow-xs", disabled && "opacity-60")}>
      <Header entry={entry} />
      <div className="mb-1">
        <Markdown>{entry.args.question ?? ""}</Markdown>
      </div>
      {entry.args.details && (
        <div className="mb-3 border-l-2 pl-3 text-sm text-muted-foreground">
          <Markdown>{entry.args.details}</Markdown>
        </div>
      )}

      {options.length > 0 ? (
        <div className="mt-3 flex flex-col gap-2">
          {options.map((option, index) => {
            const selected = picked.includes(option.value);
            return (
              <button
                key={option.value}
                type="button"
                disabled={disabled}
                aria-pressed={selected}
                onClick={() => toggle(option.value)}
                className={cn(
                  "flex w-full items-start gap-3 rounded-lg border bg-background px-3 py-2 text-left transition-colors",
                  "hover:border-ring disabled:cursor-default",
                  selected && "border-ring bg-accent",
                )}
              >
                <span className="mt-0.5 shrink-0 rounded border px-1.5 font-mono text-[11px] text-muted-foreground">
                  {(entry.letters ?? [])[index] ?? index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <Markdown className="[&_p]:mb-0 [&_p]:text-[15px]">{option.label}</Markdown>
                </span>
              </button>
            );
          })}

          {!isGraded && (
            <div className="flex items-center gap-3 rounded-lg border bg-background px-3 py-2">
              <span className="shrink-0 rounded border px-1.5 font-mono text-[11px] text-muted-foreground">
                …
              </span>
              <Input
                value={other}
                disabled={disabled}
                placeholder="其他…（点这里自己写）"
                onChange={(event) => {
                  setOther(event.target.value);
                  if (!multi && event.target.value.trim()) setPicked([]);
                }}
                className="h-8 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
              />
            </div>
          )}
        </div>
      ) : (
        <Textarea
          value={other}
          disabled={disabled}
          rows={isShortAnswer ? 3 : 4}
          placeholder={
            isShortAnswer
              ? "用你自己的话回答。几句话就够——说清因果，不用复述原话。"
              : "用你自己的话说。写得越具体，老师越能判断你哪里懂了。"
          }
          onChange={(event) => setOther(event.target.value)}
          className="mt-3"
        />
      )}

      {isGraded && (
        <label className="mt-3 flex items-center gap-3 text-xs text-muted-foreground">
          信心
          <input
            type="range"
            min={0}
            max={100}
            value={confidence}
            disabled={disabled}
            onChange={(event) => {
              setConfidence(Number(event.target.value));
              setConfidenceTouched(true);
            }}
            className="h-1 w-32 accent-[var(--primary)]"
          />
          <span className="tabular-nums">{confidence}</span>
        </label>
      )}

      <label className="mt-3 block text-xs text-muted-foreground">你的思路（可选，但这是最有用的信号）</label>
      <Textarea
        value={thinking}
        disabled={disabled}
        rows={2}
        onChange={(event) => setThinking(event.target.value)}
        className="mt-1"
      />

      {isCheck && (
        <>
          <label className="mt-3 block text-xs text-muted-foreground">读的时候在想什么（可选）</label>
          <Textarea
            value={reading}
            disabled={disabled}
            rows={2}
            onChange={(event) => setReading(event.target.value)}
            className="mt-1"
          />
        </>
      )}

      <div className="mt-3 flex items-center gap-2">
        <Button type="button" disabled={!canSubmit} onClick={() => (isGraded ? submitChoice() : submitFree())}>
          提交
        </Button>
        {isGraded && (
          <Button type="button" variant="outline" disabled={disabled} onClick={() => submitChoice(true)}>
            我不知道
          </Button>
        )}
      </div>
    </div>
  );
}

export { AnsweredCard };
