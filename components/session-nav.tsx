"use client";

import Link from "next/link";
import { Braces, FileText, Plus, X } from "lucide-react";

import { cn } from "@/lib/utils";
import type { SessionRow } from "@/lib/view-types";

const PHASE_LABEL: Record<string, string> = { probe: "探针", plan: "计划", teach: "教学" };

export function SessionNav({
  sessions,
  activeId,
  disabled,
  onSelect,
  onDelete,
}: {
  sessions: SessionRow[];
  activeId: string | null;
  disabled: boolean;
  onSelect: (id: string) => void;
  onDelete: (id: string, goal: string) => void;
}) {
  return (
    <div className="flex h-full flex-col gap-3 px-3 py-4">
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="text-[11px] tracking-[0.09em] text-muted-foreground uppercase">对话</span>
        <Link
          href="/"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <Plus className="size-3" />
          新对话
        </Link>
      </div>

      <ul className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
        {sessions.map((session) => (
          <li key={session.id}>
            <div
              role="button"
              tabIndex={0}
              onClick={() => !disabled && onSelect(session.id)}
              onKeyDown={(event) => {
                if ((event.key === "Enter" || event.key === " ") && !disabled) onSelect(session.id);
              }}
              className={cn(
                "group flex cursor-pointer items-start gap-1.5 rounded-lg border border-transparent px-2 py-1.5 transition-colors",
                "hover:bg-accent",
                session.id === activeId && "border-border bg-accent",
                disabled && "pointer-events-none opacity-60",
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="line-clamp-2 text-sm leading-snug">{session.goal}</div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                  {session.waiting && <span className="size-1.5 shrink-0 rounded-full bg-[var(--lh-success)]" />}
                  <span>
                    {PHASE_LABEL[session.phase] ?? ""}
                    {session.waiting ? " · 待你答" : ""}
                  </span>
                </div>
              </div>
              {/* Export is a plain download link, not a fetch: the browser owns
                  the save dialog and the filename comes from the server. */}
              <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                <a
                  href={"/api/sessions/" + encodeURIComponent(session.id) + "/export?format=md"}
                  download
                  title="导出为 Markdown（可读）"
                  aria-label="导出为 Markdown"
                  onClick={(event) => event.stopPropagation()}
                  className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                >
                  <FileText className="size-3.5" />
                </a>
                <a
                  href={"/api/sessions/" + encodeURIComponent(session.id) + "/export?format=json"}
                  download
                  title="导出为 JSON（原始记录）"
                  aria-label="导出为 JSON"
                  onClick={(event) => event.stopPropagation()}
                  className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                >
                  <Braces className="size-3.5" />
                </a>
                <button
                  type="button"
                  aria-label="删除这个对话"
                  onClick={(event) => {
                    event.stopPropagation();
                    onDelete(session.id, session.goal);
                  }}
                  className="rounded p-0.5 text-muted-foreground hover:text-[var(--lh-error)]"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
