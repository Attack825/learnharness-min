"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { SessionRow } from "@/lib/view-types";

const PHASE_LABEL: Record<string, string> = { probe: "探针", plan: "计划", teach: "教学" };

/**
 * The system's front door: one goal, one button. Starting a conversation moved
 * out of the sidebar so that every conversation has an address — /chat/<id> —
 * and a new one begins where it can be named.
 */
export function Home() {
  const router = useRouter();
  const [goal, setGoal] = useState("");
  const [recent, setRecent] = useState<SessionRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/api/sessions", { cache: "no-store" })
      .then((res) => res.json())
      .then((body: { sessions?: SessionRow[] }) => setRecent((body.sessions ?? []).slice(0, 5)))
      .catch(() => undefined);
  }, []);

  const start = useCallback(async () => {
    const text = goal.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ goal: text }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? "创建对话失败");
      router.push("/chat/" + body.sessionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }, [goal, busy, router]);

  return (
    <main className="mx-auto flex h-dvh w-full max-w-[640px] flex-col justify-center px-6">
      <h1 className="text-lg font-semibold">learnharness-min</h1>
      <p className="mt-1 mb-5 text-sm text-muted-foreground">
        给一个目标。它先量出你的边界，再一路教到那儿。
      </p>

      <Textarea
        autoFocus
        rows={4}
        value={goal}
        disabled={busy}
        placeholder="例如：我想真正理解交叉熵为什么是这个形式"
        onChange={(event) => setGoal(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            void start();
          }
        }}
      />
      <div className="mt-3 flex items-center gap-3">
        <Button onClick={() => void start()} disabled={busy || !goal.trim()}>
          {busy ? "正在开始…" : "开始"}
        </Button>
        {error && <span className="text-xs text-[var(--lh-error)]">{error}</span>}
      </div>

      {recent.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-2 text-[11px] tracking-[0.09em] text-muted-foreground uppercase">最近的对话</h2>
          <ul className="flex flex-col gap-1">
            {recent.map((session) => (
              <li key={session.id}>
                <Link
                  href={"/chat/" + session.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-transparent px-2 py-1.5 text-sm hover:border-border hover:bg-accent"
                >
                  <span className="truncate">{session.goal}</span>
                  <span className="shrink-0 text-[11.5px] text-muted-foreground">
                    {PHASE_LABEL[session.phase] ?? ""}
                    {session.waiting ? " · 待你答" : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
