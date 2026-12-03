"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";

import { Diagram, Markdown } from "@/components/markdown";
import { AnsweredCard, QuestionCard, type Answer } from "@/components/question-card";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Textarea } from "@/components/ui/textarea";
import type { Entry, QuestionEntry, View } from "@/lib/view-types";

function PlanCard({ source }: { source: string }) {
  return (
    <div className="rounded-xl border bg-card p-4 shadow-xs">
      <div className="mb-2 text-[11px] tracking-wide text-muted-foreground uppercase">路线图</div>
      <Diagram source={source} />
    </div>
  );
}

/** A check arrives collapsed: the learner opens it after reading. */
function CheckGate({
  entry,
  disabled,
  onSubmit,
}: {
  entry: QuestionEntry;
  disabled: boolean;
  onSubmit: (answer: Answer) => void;
}) {
  return (
    <Collapsible className="rounded-xl border bg-card shadow-xs">
      <CollapsibleTrigger className="group flex w-full items-center gap-2 px-4 py-3 text-left text-sm text-muted-foreground transition-colors hover:text-foreground">
        <ChevronRight className="size-4 transition-transform group-data-[state=open]:rotate-90" />
        检查理解
      </CollapsibleTrigger>
      <CollapsibleContent className="px-4 pb-4">
        <QuestionCard entry={entry} disabled={disabled} onSubmit={onSubmit} />
      </CollapsibleContent>
    </Collapsible>
  );
}

export function Thread({
  view,
  live,
  busy,
  activity,
  sentText,
  onAnswer,
  onRewind,
  scrollRef,
}: {
  view: View | null;
  live: string;
  busy: boolean;
  activity: string | null;
  sentText: string | null;
  onAnswer: (toolCallId: string, answer: Answer) => void;
  onRewind?: (toolCallId: string) => void;
  scrollRef: React.RefObject<HTMLDivElement | null>;
}) {
  // Follow the stream, but never fight a reader who scrolled up to re-read.
  const stick = useRef(true);

  useEffect(() => {
    const node = scrollRef?.current;
    if (!node || !stick.current) return;
    node.scrollTop = node.scrollHeight;
  }, [live, view?.entries.length, sentText]);

  const entries: Entry[] = view?.entries ?? [];
  const pendingId = view?.pending?.toolCallId;

  return (
    <div
      ref={scrollRef}
      data-testid="thread"
      className="h-full overflow-y-auto"
      onScroll={() => {
        const node = scrollRef.current;
        if (!node) return;
        stick.current = node.scrollHeight - node.scrollTop - node.clientHeight < 80;
      }}
    >
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4 px-6 py-7">
        {entries.map((entry) => {
          if (entry.kind === "user") {
            return (
              <div
                key={entry.id}
                className="max-w-[80%] self-end rounded-lg bg-accent px-3 py-2 text-[15px] whitespace-pre-wrap"
              >
                {entry.text}
              </div>
            );
          }
          if (entry.kind === "assistant") {
            return <Markdown key={entry.id}>{entry.text}</Markdown>;
          }
          if (entry.kind === "plan") {
            return (
              <div key={entry.id} id={"rail-plan-" + entry.id}>
                <PlanCard source={entry.mermaid} />
              </div>
            );
          }
          if (entry.answered) {
            return (
              <div key={entry.id} id={"rail-" + entry.toolCallId}>
                <AnsweredCard entry={entry} onRewind={onRewind} />
              </div>
            );
          }
          if (entry.toolCallId !== pendingId) return null;
          return (
            <div key={entry.id} id={"rail-" + entry.toolCallId}>
              {entry.args.type === "check" ? (
                <CheckGate
                  entry={entry}
                  disabled={busy}
                  onSubmit={(answer) => onAnswer(entry.toolCallId, answer)}
                />
              ) : (
                <QuestionCard
                  entry={entry}
                  disabled={busy}
                  onSubmit={(answer) => onAnswer(entry.toolCallId, answer)}
                />
              )}
            </div>
          );
        })}

        {sentText && (
          <div className="max-w-[80%] self-end rounded-lg bg-accent px-3 py-2 text-[15px] whitespace-pre-wrap">
            {sentText}
          </div>
        )}

        {live && <Markdown className="opacity-60">{live}</Markdown>}

        {busy && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span>{live ? activity ?? "思考中" : activity ?? "思考中"}</span>
            <span className="flex gap-1">
              <i className="size-1 animate-pulse rounded-full bg-current" />
              <i className="size-1 animate-pulse rounded-full bg-current [animation-delay:150ms]" />
              <i className="size-1 animate-pulse rounded-full bg-current [animation-delay:300ms]" />
            </span>
          </div>
        )}

        {!view && !busy && (
          <p className="mt-16 text-center text-sm text-muted-foreground">
            找不到这个对话。<a href="/" className="underline underline-offset-2">回到首页</a>
          </p>
        )}
      </div>
    </div>
  );
}

function StartCard({ onStart }: { onStart: (goal: string) => void }) {
  const [goal, setGoal] = useState("");
  return (
    <div className="mx-auto mt-16 w-full max-w-[460px] text-center">
      <h2 className="mb-2 text-lg font-semibold">先开一个对话</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        给它一个目标。例如：我想真正理解交叉熵为什么是这个形式。
      </p>
      <Textarea
        value={goal}
        rows={3}
        autoFocus
        placeholder="我想理解……"
        onChange={(event) => setGoal(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            if (goal.trim()) onStart(goal.trim());
          }
        }}
      />
      <Button className="mt-2 w-full" disabled={!goal.trim()} onClick={() => onStart(goal.trim())}>
        开始
      </Button>
    </div>
  );
}
