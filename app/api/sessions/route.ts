import { createSession, listSessions, loadActive } from "@/src/store.ts";
import { pendingQuestion, phaseOf } from "@/src/derive.ts";

export const dynamic = "force-dynamic";

/** The list rows carry what earns a conversation its place: where it is, and
 *  whether it is waiting on the learner. Both derived, never stored. */
function sessionList() {
  const active = loadActive();
  return {
    activeId: active?.id ?? null,
    // Drills are practice records, not conversations: they never appear in the
    // teaching list (their own page is the way back to them).
    sessions: listSessions()
      .filter((session) => session.kind !== "drill")
      .map((session) => ({
      id: session.id,
      goal: session.goal,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      phase: phaseOf(session),
      waiting: Boolean(pendingQuestion(session.messages)),
        active: session.id === active?.id,
      })),
  };
}

export async function GET(): Promise<Response> {
  return Response.json(sessionList());
}

export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as { goal?: unknown };
  const goal = typeof body.goal === "string" ? body.goal.trim() : "";
  if (!goal) return Response.json({ error: "A goal is required." }, { status: 400 });
  const session = createSession(goal);
  return Response.json({ ok: true, sessionId: session.id });
}
