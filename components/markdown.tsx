"use client";

import { memo, useEffect, useState } from "react";
import { Streamdown } from "streamdown";
import { cjk } from "@streamdown/cjk";
import { code as codePlugin } from "@streamdown/code";
import { createMathPlugin } from "@streamdown/math";

import { cn } from "@/lib/utils";
import { repairLatexControls } from "@/src/latex-repair.ts";

/**
 * Markdown rendering is streamdown's job, not ours: the original app renders
 * every learner-facing field with it, and the doctrine's promises (LaTeX
 * everywhere, CJK-aware line breaking, tables, fenced code) are promises about
 * THAT renderer. Hand-rolling it was the single biggest quality mistake in the
 * first build.
 *
 * Two deltas from the default config, both from this app's doctrine:
 *  - single-dollar inline math ($x$) is what the prompts teach the model to write;
 *  - ```mermaid fences render as diagrams instead of code.
 */
const math = createMathPlugin({ singleDollarTextMath: true });

const plugins = { cjk, code: codePlugin, math };

// One mermaid render per distinct source, ever: the transcript re-renders on
// every streamed delta.
const diagramCache = new Map<string, string>();
let mermaidReady: Promise<typeof import("mermaid").default> | null = null;
let diagramSeq = 0;

function loadMermaid() {
  if (!mermaidReady) {
    mermaidReady = import("mermaid").then((mod) => {
      const mermaid = mod.default;
      mermaid.initialize({
        startOnLoad: false,
        theme: "dark",
        securityLevel: "strict",
        fontFamily: 'ui-serif, "Songti SC", Georgia, serif',
        flowchart: { htmlLabels: true, useMaxWidth: true, curve: "basis", wrappingWidth: 300 },
      });
      return mermaid;
    });
  }
  return mermaidReady;
}

export function Diagram({ source }: { source: string }) {
  const [svg, setSvg] = useState<string | null>(() => diagramCache.get(source) ?? null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (diagramCache.has(source)) {
      setSvg(diagramCache.get(source) ?? null);
      return;
    }
    let alive = true;
    setError(null);
    void (async () => {
      try {
        const mermaid = await loadMermaid();
        const { svg: rendered } = await mermaid.render("d" + ++diagramSeq, source);
        diagramCache.set(source, rendered);
        if (alive) setSvg(rendered);
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      alive = false;
    };
  }, [source]);

  if (error) {
    return (
      <div className="lh-diagram">
        <div className="lh-diagram-error">这张图渲染不出来（语法错误），下面是它的源文本：</div>
        <pre>
          <code>{source}</code>
        </pre>
      </div>
    );
  }
  if (!svg) {
    return (
      <div className="lh-diagram text-sm text-muted-foreground" aria-busy="true">
        正在画图…
      </div>
    );
  }
  return <div className="lh-diagram" dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** Fenced code: mermaid becomes a diagram, everything else stays code. */
function CodeBlock({
  className,
  children,
  ...props
}: React.ComponentProps<"code"> & { node?: unknown }) {
  const language = /language-([\w-]+)/.exec(className ?? "")?.[1];
  const text = String(children ?? "").replace(/\n$/, "");
  if (language === "mermaid") return <Diagram source={text} />;
  return (
    <code className={className} {...props}>
      {children}
    </code>
  );
}

function MarkdownImpl({ children, className }: { children: string; className?: string }) {
  return (
    <Streamdown
      className={cn("lh-prose size-full", className)}
      plugins={plugins}
      components={{ code: CodeBlock }}
    >
      {/* A model that forgets to escape a backslash in JSON turns \frac into
          a form feed + "rac"; repair what is unambiguous, render the rest. */}
      {repairLatexControls(children)}
    </Streamdown>
  );
}


/**
 * Parsing markdown and running KaTeX is the expensive part of a transcript
 * render. The input is a string, so an unchanged message must not be parsed
 * again — without this, every streamed delta (and every refresh) re-parsed the
 * whole conversation.
 */
export const Markdown = memo(MarkdownImpl);
