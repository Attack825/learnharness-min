"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { Thread } from "@/components/thread";
import type { Answer } from "@/components/question-card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { View } from "@/lib/view-types";

/**
 * The drill mode: ask a short-answer question, read the answer, say what it
 * shows, ask the next one. It has its own record and its own page, so nothing
 * here can touch the lesson's plan.
 */
export function Drill({
  sessionId,
  originChatId,
  initialView,
}: {
  sessionId: string;
  originChatId: string;
  initialView: View;
}) {
  const [view, setView] = useState<View>(initialView);
  const [live, setLive] = useState("");
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState<string | null>(null);
  const [sentText, setSentText] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/session?id=" + encodeURIComponent(sessionId), { cache: "no-store" });
    const body = (await res.json()) as View & { session: unknown };
    if (body.session) setView(body as View);
    setLive("");
  }, [sessionId]);

  const run = useCallback(
    async (payload: Record<string, unknown>, optimistic: string | null) => {
      setError(null);
      setBusy(true);
      setActivity("思考中");
      if (optimistic) setSentText(optimistic);
      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sessionId, ...payload }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error((body as { error?: string }).error ?? "请求失败");
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        if (optimistic) setDraft(optimistic);
      } finally {
        await refresh();
        setBusy(false);
        setSentText(null);
        setActivity(null);
      }
    },
    [refresh, sessionId],
  );

  // An empty drill starts itself: the click created the record, the first
  // question is the first turn.
  useEffect(() => {
    if (started.current) return;
    if (initialView.entries.length > 0) return;
    started.current = true;
    void run({ input: { type: "text", text: "开始出题。" } }, "开始出题。");
  }, [initialView.entries.length, run]);

  useEffect(() => {
    const source = new EventSource("/api/stream");
    source.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as { type?: string; text?: string; state?: string };
        if (payload.type === "delta" && payload.text) setLive((prev) => prev + payload.text);
        else if (payload.type === "tool") setActivity("正在出题");
        else if (payload.type === "settled") void refresh().then(() => { setBusy(false); setSentText(null); });
      } catch {
        /* ignore malformed frames */
      }
    };
    return () => source.close();
  }, [refresh]);

  const answer = (toolCallId: string, value: Answer) => {
    void run({ input: { type: "answer", toolCallId, answer: value } }, null);
  };

  const send = () => {
    const text = draft.trim();
    if (!text || busy || !view) return;
    setDraft("");
    void run({ input: { type: "text", text } }, text);
  };

  // The opener is the app's, not the learner's: don't show it as his words.
  const shown = { ...view, entries: view.entries.filter((e) => !(e.kind === "user" && e.text === "开始出题。")) };

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b px-4">
        <Link
          href={"/chat/" + originChatId}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          回到课程
        </Link>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">简答练习</div>
          <div className="truncate text-[11.5px] text-muted-foreground">{view.session.goal}</div>
        </div>
      </header>

      <div className="relative min-h-0 flex-1">
        <Thread
          view={shown}
          live={live}
          busy={busy}
          activity={activity}
          sentText={sentText}
          onAnswer={answer}
          scrollRef={scrollRef}
        />
      </div>


    </div>
  );
}
