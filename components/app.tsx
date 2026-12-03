"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { List, Map as MapIcon } from "lucide-react";

import { Composer } from "@/components/composer";
import { PlanPanel } from "@/components/plan-panel";
import { QuestionRail, type RailItem } from "@/components/question-rail";
import { SessionNav } from "@/components/session-nav";
import { Thread } from "@/components/thread";
import type { Answer } from "@/components/question-card";
import { Button } from "@/components/ui/button";
import type { SessionRow, View } from "@/lib/view-types";

const PHASE_LABEL: Record<string, string> = { probe: "探针 · 测量你的边界", plan: "计划 · 等你确认", teach: "教学" };

const TOOL_ACTIVITY: Record<string, string> = {
  probe: "正在出题",
  recall: "正在出题",
  quiz: "正在出题",
  explain: "正在出题",
  ask_user_question: "正在问你一件事",
  probe_done: "正在写评估",
  plan_init: "正在整理路线",
};

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? "请求失败");
  return body as T;
}

export function App() {
  const [view, setView] = useState<View | null>(null);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [live, setLive] = useState("");
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState<string | null>(null);
  const [sentText, setSentText] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const threadScrollRef = useRef<HTMLDivElement>(null);

  // One tick per question in this conversation: a long lesson is flipped
  // through, not scrolled through.
  const railItems = useMemo<RailItem[]>(() => {
    const items: RailItem[] = [];
    for (const entry of view?.entries ?? []) {
      if (entry.kind === "plan") {
        items.push({ id: "rail-plan-" + entry.id, label: "路线图", preview: "这一课的路线图，点击跳过去", state: "plan" });
        continue;
      }
      if (entry.kind !== "question") continue;
      const type = entry.args.type;
      const label =
        type === "predict" ? "预测" : type === "check" ? "检查" : entry.toolName === "ask_user_question" ? "提问" : "探针";
      const answered = entry.answered;
      const state: RailItem["state"] = !answered
        ? "pending"
        : answered.kind === "choice"
          ? answered.dontKnow
            ? "skip"
            : answered.correct
              ? "correct"
              : "wrong"
          : "skip";
      items.push({ id: "rail-" + entry.toolCallId, label, preview: entry.args.question ?? "", state });
    }
    return items;
  }, [view]);

  const refresh = useCallback(async () => {
    const [list, session] = await Promise.all([
      json<{ activeId: string | null; sessions: SessionRow[] }>("/api/sessions"),
      json<View & { session: View["session"] | null }>("/api/session"),
    ]);
    setSessions(list.sessions ?? []);
    setActiveId(list.activeId ?? null);
    setView((session as { session: unknown }).session ? (session as View) : null);
    setLive("");
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // One stream per window. It carries progress only; the record is the truth,
  // so every settle refetches.
  useEffect(() => {
    const source = new EventSource("/api/stream");
    source.onmessage = (event) => {
      let payload: { type?: string; text?: string; name?: string; state?: string };
      try {
        payload = JSON.parse(event.data);
      } catch {
        return;
      }
      if (payload.type === "delta" && payload.text) setLive((prev) => prev + payload.text);
      else if (payload.type === "status" && payload.state === "running") {
        setBusy(true);
        setActivity((prev) => prev ?? "思考中");
      } else if (payload.type === "tool" && payload.name) setActivity(TOOL_ACTIVITY[payload.name] ?? "处理中");
      else if (payload.type === "settled") {
        void refresh().then(() => {
          setBusy(false);
          setSentText(null);
          setActivity(null);
        });
      }
    };
    source.onerror = () => {
      /* EventSource reconnects on its own; a dropped stream only costs deltas. */
    };
    return () => source.close();
  }, [refresh]);

  const startTurn = useCallback(
    async (text: string | null, run: () => Promise<void>) => {
      setError(null);
      setBusy(true);
      setActivity("思考中");
      if (text !== null) setSentText(text);
      try {
        await run();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        if (text !== null) setDraft(text);
      } finally {
        await refresh();
        setBusy(false);
        setSentText(null);
        setActivity(null);
      }
    },
    [refresh],
  );

  const sendText = (text: string) =>
    startTurn(text, async () => {
      await json("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ input: { type: "text", text } }),
      });
    });

  const sendAnswer = (toolCallId: string, answer: Answer) =>
    startTurn(null, async () => {
      await json("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ input: { type: "answer", toolCallId, answer } }),
      });
    });

  const createConversation = (goal: string) =>
    startTurn(goal, async () => {
      await json("/api/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ goal }),
      });
      await refresh();
      await json("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ input: { type: "text", text: goal } }),
      });
    });

  const selectConversation = async (id: string) => {
    setNavOpen(false);
    await json("/api/sessions/" + encodeURIComponent(id) + "/select", { method: "POST" });
    await refresh();
  };

  const deleteConversation = async (id: string, goal: string) => {
    if (!window.confirm("删除这个对话？\n\n" + goal)) return;
    await json("/api/sessions/" + encodeURIComponent(id), { method: "DELETE" });
    await refresh();
  };

  const pending = view?.pending ?? null;
  // A question that takes words can be answered from the composer; one that
  // takes a choice cannot (the answer must name an option value).
  const pendingFree = Boolean(
    pending && (pending.toolName === "ask_user_question" || pending.toolName === "recall" || pending.toolName === "explain"),
  );

  const submitDraft = () => {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    if (pending && pendingFree) {
      void sendAnswer(pending.toolCallId, { kind: "free", text });
      return;
    }
    void sendText(text);
  };

  /** Take the learner to the question that is blocking the composer, and open
   *  it if it arrived collapsed (a check). */
  const goToPending = () => {
    const id = pending?.toolCallId;
    if (!id) return;
    const card = document.getElementById("rail-" + id);
    if (!card) return;
    const trigger = card.querySelector<HTMLElement>('[data-slot="collapsible-trigger"]');
    const wasClosed = Boolean(trigger && trigger.getAttribute("data-state") !== "open");
    if (trigger && wasClosed) trigger.click();

    // The card grows when it opens, so the first scroll measures the old
    // height and lands short — measure again after layout settles, and align to
    // the top so the whole card (question, options, fields) is in view.
    const scroll = () => card.scrollIntoView({ behavior: "smooth", block: "start" });
    if (wasClosed) window.setTimeout(scroll, 80);
    else scroll();
  };

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b px-4">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="lg:hidden"
          aria-label="打开对话列表"
          onClick={() => setNavOpen(true)}
        >
          <List className="size-4" />
        </Button>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{view?.session.goal ?? "还没有对话"}</div>
          <div className="truncate text-[11.5px] text-muted-foreground">
            {view ? (PHASE_LABEL[view.phase] ?? "") : ""}
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="xl:hidden"
          aria-label="打开计划"
          onClick={() => setPlanOpen(true)}
        >
          <MapIcon className="size-4" />
        </Button>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-[248px] shrink-0 border-r lg:block">
          <SessionNav
            sessions={sessions}
            activeId={activeId}
            disabled={busy}
            onSelect={(id) => void selectConversation(id)}
            onCreate={(goal) => void createConversation(goal)}
            onDelete={(id, goal) => void deleteConversation(id, goal)}
          />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1">
            <Thread
              view={view}
              live={live}
              busy={busy}
              activity={activity}
              sentText={sentText}
              onAnswer={sendAnswer}
              onStart={(goal) => void createConversation(goal)}
              scrollRef={threadScrollRef}
            />
            <QuestionRail items={railItems} scrollRef={threadScrollRef} />
          </div>
          {/* The plan ends the turn by design: the learner confirms before
              teaching starts. Say so, instead of leaving him in silence. */}
          {view?.phase === "plan" && !view.pending && (
            <div className="mx-auto w-full max-w-[720px] px-6 pb-1">
              <div className="flex items-center justify-between gap-3 rounded-lg border bg-card px-4 py-2.5 text-sm">
                <span className="text-muted-foreground">
                  路线图已出。看过没问题就开始第一课；要改，直接在这儿说。
                </span>
                <Button size="sm" disabled={busy} onClick={() => void sendText("开始")}>
                  开始
                </Button>
              </div>
            </div>
          )}

          <Composer
            view={view}
            busy={busy}
            value={draft}
            onChange={setDraft}
            onSubmit={() => submitDraft()}
            pendingFree={pendingFree}
            onGoToPending={goToPending}
          />
          {error && <p className="mx-auto w-full max-w-[720px] px-6 pb-3 text-xs text-[var(--lh-error)]">{error}</p>}
        </div>

        <aside className="hidden w-[280px] shrink-0 overflow-y-auto border-l xl:block">
          <PlanPanel view={view} />
        </aside>
      </div>

      {navOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setNavOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-[284px] border-r bg-background">
            <SessionNav
              sessions={sessions}
              activeId={activeId}
              disabled={busy}
              onSelect={(id) => void selectConversation(id)}
              onCreate={(goal) => {
                setNavOpen(false);
                void createConversation(goal);
              }}
              onDelete={(id, goal) => void deleteConversation(id, goal)}
            />
          </div>
        </div>
      )}

      {planOpen && (
        <div className="fixed inset-0 z-40 xl:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setPlanOpen(false)} />
          <div className="absolute inset-y-0 right-0 w-[300px] overflow-y-auto border-l bg-background">
            <PlanPanel view={view} />
          </div>
        </div>
      )}
    </div>
  );
}
