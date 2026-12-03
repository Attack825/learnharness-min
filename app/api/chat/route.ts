import { engine } from "@/src/config.ts";
import { createSession, loadActive, loadSession, setActive } from "@/src/store.ts";
import { TurnRejected, runTurn } from "@/src/turn.ts";
import { broadcast, deltaOf, isBusy, setBusy } from "../stream/bus.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * One input event -> one turn. The turn is a server-side process: the response
 * is only its acknowledgement, and the page refetches the canonical record when
 * it settles.
 */
export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as {
    input?: { type?: string };
    sessionId?: unknown;
  } | null;
  const input = body?.input as { type?: string } | undefined;
  const sessionId = typeof body?.sessionId === "string" ? body.sessionId : undefined;
  if (!input || (input.type !== "text" && input.type !== "answer" && input.type !== "compress")) {
    return Response.json({ error: "Expected input of type text, answer or compress." }, { status: 400 });
  }

  // A conversation page names its conversation; the home page lets the server
  // pick (created on the first message).
  let session = sessionId ? loadSession(sessionId) : loadActive();
  if (sessionId && !session) return Response.json({ error: "No such conversation." }, { status: 404 });
  if (!session) {
    if (input.type !== "text") return Response.json({ error: "Start a conversation first." }, { status: 400 });
    session = createSession(String((input as { text?: string }).text ?? ""));
  }
  if (session.id !== loadActive()?.id) setActive(session.id);

  if (isBusy()) return Response.json({ error: "A turn is already running." }, { status: 409 });
  setBusy(true);
  broadcast({ type: "status", state: "running" });

  try {
    await runTurn(session, input as never, engine(), {
      onEvent(event: unknown) {
        const delta = deltaOf(event);
        if (delta) broadcast({ type: "delta", text: delta });
        const e = event as { type?: string; toolName?: string };
        if (e?.type === "tool_execution_start" && e.toolName) broadcast({ type: "tool", name: e.toolName });
      },
    });
    return Response.json({ ok: true, sessionId: session.id });
  } catch (err) {
    if (err instanceof TurnRejected) {
      return Response.json({ error: err.message }, { status: err.status });
    }
    console.error("[turn]", err);
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  } finally {
    setBusy(false);
    broadcast({ type: "settled" });
  }
}
