import { isQuestionTool } from "@/src/derive.ts";
import { loadSession, saveSession } from "@/src/store.ts";
import { isBusy } from "../../../stream/bus.ts";

export const dynamic = "force-dynamic";

/**
 * Rewind a conversation to just before one answer.
 *
 * The record is a line: an answer and the teacher's reaction to it are one
 * unit. Removing the answer while keeping the reaction would leave a record
 * that contradicts itself, so a rewind drops the answer AND everything after
 * it — the conversation returns to "the question has just been posed".
 *
 * Only an answered QUESTION can be a target, and only when no turn is running.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as { toolCallId?: unknown };
  const toolCallId = typeof body.toolCallId === "string" ? body.toolCallId : "";
  if (!toolCallId) return Response.json({ error: "A toolCallId is required." }, { status: 400 });

  if (isBusy()) return Response.json({ error: "A turn is running — wait for it to settle." }, { status: 409 });

  const session = loadSession(id);
  if (!session) return Response.json({ error: "No such conversation." }, { status: 404 });

  const index = session.messages.findIndex(
    (message) => message.role === "toolResult" && (message as { toolCallId?: string }).toolCallId === toolCallId,
  );
  if (index < 0) return Response.json({ error: "That answer is not in this conversation." }, { status: 404 });

  const result = session.messages[index] as { toolName?: string };
  if (!result.toolName || !isQuestionTool(result.toolName)) {
    return Response.json({ error: "Only an answer to a question can be undone." }, { status: 400 });
  }

  const removed = session.messages.length - index;
  session.messages = session.messages.slice(0, index);
  saveSession(session);
  return Response.json({ ok: true, removed, sessionId: session.id });
}
