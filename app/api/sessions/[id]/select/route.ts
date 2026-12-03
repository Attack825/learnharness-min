import { loadSession, setActive } from "@/src/store.ts";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  const session = loadSession(id);
  if (!session) return Response.json({ error: "No such conversation." }, { status: 404 });
  setActive(session.id);
  return Response.json({ ok: true, sessionId: session.id });
}
