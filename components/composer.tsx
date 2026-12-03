"use client";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { View } from "@/lib/view-types";

/**
 * The one text entry.
 *
 * A pending question blocks the composer on purpose: an answer must arrive as
 * that tool call's result, or the agent is left staring at an unanswered call
 * forever. But "blocked" is not the same as "dead":
 *
 *  - a question that takes WORDS (ask / recall / explain) can be answered right
 *    here — the typed text is dispatched as that answer;
 *  - a question that takes a CHOICE cannot, so the composer says where to go
 *    instead of silently disabling itself.
 */
export function Composer({
  view,
  busy,
  value,
  onChange,
  onSubmit,
  pendingFree,
  onCompress,
  compressDisabled,
}: {
  view: View | null;
  busy: boolean;
  value: string;
  onChange: (text: string) => void;
  onSubmit: (text: string) => void;
  pendingFree: boolean;
  onCompress: () => void;
  compressDisabled: boolean;
}) {
  const pending = Boolean(view?.pending);
  const blockedByChoice = pending && !pendingFree;
  const disabled = busy || !view || blockedByChoice;

  const placeholder = !view
    ? "先开一个对话"
    : blockedByChoice
      ? "先回答上面那道选择题"
      : pendingFree
        ? "用你自己的话回答上面那道题"
        : view.phase === "plan"
          ? "对计划有异议就直说……"
          : "继续说……";

  const send = () => {
    const trimmed = value.trim();
    if (!trimmed || disabled || busy) return;
    onSubmit(trimmed);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
      className="mx-auto w-full max-w-[720px] px-6 pt-2 pb-4"
    >
      <div className="flex items-end gap-2">
        <Textarea
          value={value}
          rows={2}
          disabled={disabled}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              send();
            }
          }}
          className="min-h-[44px] resize-none"
        />
        <Button
          type="button"
          variant="outline"
          disabled={compressDisabled}
          onClick={onCompress}
          title="就到现在为止的内容，让老师出一道压缩题考你"
          className="h-[44px] shrink-0"
        >
          压缩自测
        </Button>
        <Button type="submit" disabled={disabled || !value.trim()} className="h-[44px]">
          发送
        </Button>
      </div>

    </form>
  );
}
