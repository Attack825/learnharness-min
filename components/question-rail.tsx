"use client";

import { useEffect, useState } from "react";

import { Markdown } from "@/components/markdown";
import { cn } from "@/lib/utils";

export interface RailItem {
  /** The DOM id of the question card this tick points at. */
  id: string;
  label: string;
  preview: string;
  state: "pending" | "correct" | "wrong" | "skip" | "plan";
}

const STATE_DOT: Record<RailItem["state"], string> = {
  pending: "bg-[var(--lh-warning)]",
  correct: "bg-[var(--lh-success)]",
  wrong: "bg-[var(--lh-error)]",
  skip: "bg-muted-foreground",
  plan: "bg-[var(--lh-accent)]",
};

/** Plain text for the accessible label (no markdown, no LaTeX). */
function plainOf(text: string): string {
  return text
    .replace(/\$\$([\s\S]+?)\$\$/g, "$1")
    .replace(/\$([^$]+?)\$/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\x60([^\x60]+)\x60/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** The bubble renders markdown, so formulas are formulas. Display math would
 *  blow a 256px bubble apart, so it is folded back to inline for the preview
 *  only — the full question still renders properly in the card. */
function previewSource(text: string): string {
  return text.replace(/\$\$([\s\S]+?)\$\$/g, (_, body) => "$" + String(body).replace(/\s+/g, " ").trim() + "$");
}

/**
 * The right-edge rail: one tick per question in THIS conversation, so a long
 * lesson can be flipped through instead of scrolled. The unit is the question,
 * not the message — questions are where the conversation changes direction, and
 * they are what you come back to re-read.
 */
export function QuestionRail({
  items,
  scrollRef,
}: {
  items: RailItem[];
  scrollRef: React.RefObject<HTMLDivElement | null>;
}) {
  const [active, setActive] = useState<string | null>(null);
  // The preview is POSITION: FIXED at the tick's own coordinates: the rail sits
  // inside a scrollable column, and any absolutely-positioned card would be
  // clipped by that column's overflow.
  const [tip, setTip] = useState<{ id: string; left: number; top: number } | null>(null);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root || items.length === 0) return;
    const targets = items
      .map((item) => document.getElementById(item.id))
      .filter((node): node is HTMLElement => Boolean(node));
    if (!targets.length) return;

    // The "you are here" tick is the card crossing the middle of the viewport.
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { root, rootMargin: "-45% 0px -50% 0px", threshold: 0 },
    );
    for (const target of targets) observer.observe(target);
    return () => observer.disconnect();
  }, [items, scrollRef]);

  if (items.length < 2) return null;

  const jump = (id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.classList.add("rail-flash");
    window.setTimeout(() => target.classList.remove("rail-flash"), 1000);
  };

  return (
    <div className="pointer-events-none absolute inset-y-0 right-0 z-20 hidden items-center pr-1 md:flex">
      <div className="pointer-events-auto flex max-h-[70vh] flex-col items-end gap-0.5 overflow-y-auto py-6 pr-1">
        {items.map((item) => (
          <div key={item.id} className="relative flex items-center">
            <button
              type="button"
              aria-label={plainOf(item.preview).slice(0, 40)}
              onClick={() => jump(item.id)}
              onMouseEnter={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                setTip({ id: item.id, left: rect.left, top: rect.top + rect.height / 2 });
              }}
              onMouseLeave={() => setTip(null)}
              onFocus={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                setTip({ id: item.id, left: rect.left, top: rect.top + rect.height / 2 });
              }}
              onBlur={() => setTip(null)}
              className={cn(
                "group flex h-2.5 items-center rounded-full transition-all",
                "focus-visible:outline-none",
              )}
            >
              <span
                className={cn(
                  "h-px rounded-full transition-all duration-150",
                  active === item.id || tip?.id === item.id
                    ? "w-5 bg-foreground"
                    : "w-3 bg-border group-hover:w-4 group-hover:bg-muted-foreground",
                )}
              />
            </button>
          </div>
        ))}
      </div>

      {tip && (
        <div
          className="pointer-events-none fixed z-50 w-64 pr-2"
          style={{ left: tip.left, top: tip.top, transform: "translate(-100%, -50%)" }}
        >
          <div className="rounded-xl border bg-popover px-3 py-2 shadow-lg">
            <div className="mb-1 flex items-center gap-1.5 text-[10.5px] tracking-wide text-muted-foreground uppercase">
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  STATE_DOT[items.find((i) => i.id === tip.id)?.state ?? "pending"],
                )}
              />
              {items.find((i) => i.id === tip.id)?.label}
            </div>
            <div className="line-clamp-3 text-[13px] leading-snug text-popover-foreground [&_.katex]:text-[0.95em] [&_p]:mb-0">
              <Markdown>{previewSource(items.find((i) => i.id === tip.id)?.preview ?? "")}</Markdown>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
