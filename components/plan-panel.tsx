"use client";

import { cn } from "@/lib/utils";
import type { View } from "@/lib/view-types";

type Node = { id: string; title: string };

function Group({ title, nodes, className }: { title: string; nodes: Node[]; className?: string }) {
  if (!nodes.length) return null;
  return (
    <section className="mb-4">
      <h4 className="mb-1.5 text-[11px] tracking-[0.09em] text-muted-foreground uppercase">{title}</h4>
      <ul className="flex flex-col gap-1.5">
        {nodes.map((node) => (
          <li key={node.id} className={cn("flex gap-1.5 text-sm leading-snug text-muted-foreground", className)}>
            {node.title}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Where the learner is on the map — derived from the transcript, never stored. */
export function PlanPanel({ view }: { view: View | null }) {
  const plan = view?.plan;
  if (!plan?.nodes.length) {
    return (
      <p className="px-4 py-5 text-sm text-muted-foreground">探针结束后，这里会出现这条路线的地图。</p>
    );
  }

  const seen = new Set(view?.seenNodes ?? []);
  const current = view?.currentNodeId;
  const groups: Record<"current" | "done" | "todo", Node[]> = { current: [], done: [], todo: [] };
  for (const node of plan.nodes) {
    if (node.id === current) groups.current.push(node);
    else if (seen.has(node.id)) groups.done.push(node);
    else groups.todo.push(node);
  }

  return (
    <div className="px-4 py-5">
      <div className="mb-3 text-[11px] tracking-wide text-muted-foreground uppercase">计划</div>
      {groups.current.length > 0 && (
        <section className="mb-4">
          <h4 className="mb-1.5 text-[11px] tracking-[0.09em] text-muted-foreground uppercase">当前</h4>
          <ul className="flex flex-col gap-1.5">
            {groups.current.map((node) => (
              <li key={node.id} className="flex gap-1.5 text-sm leading-snug font-semibold">
                <span className="text-[var(--lh-accent)]">▸</span>
                {node.title}
              </li>
            ))}
          </ul>
        </section>
      )}
      <Group title="已到" nodes={groups.done} className="before:content-['✓'] before:text-[var(--lh-success)]" />
      <Group title="待学" nodes={groups.todo} />
    </div>
  );
}
