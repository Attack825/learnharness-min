import { deleteSession } from "@/src/store.ts";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  if (!deleteSession(id)) return Response.json({ error: "No such conversation." }, { status: 404 });
  return Response.json({ ok: true });
}
