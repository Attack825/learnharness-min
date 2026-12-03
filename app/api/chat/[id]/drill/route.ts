import { createDrill, findDrill } from "@/src/store.ts";

export const dynamic = "force-dynamic";

/**
 * Start — or resume — the short-answer drill for one teaching conversation.
 *
 * A drill is its own record with its own id, linked by `originChatId`. That is
 * what makes it OUTSIDE the plan: nothing it does can reach the teaching
 * transcript, the map, or the next teaching turn.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  const existing = findDrill(id);
  if (existing) return Response.json({ ok: true, drillId: existing.id, resumed: true });
  const drill = createDrill(id);
  if (!drill) return Response.json({ error: "No such conversation." }, { status: 404 });
  return Response.json({ ok: true, drillId: drill.id, resumed: false });
}
