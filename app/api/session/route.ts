import { loadActive, loadSession } from "@/src/store.ts";
import { projectSession } from "@/src/view.ts";

export const dynamic = "force-dynamic";

/** `?id=` addresses one conversation (the /chat/[id] route); without it the
 *  active one answers (the home page's "continue where you left off"). */
export async function GET(request: Request): Promise<Response> {
  const id = new URL(request.url).searchParams.get("id");
  const session = id ? loadSession(id) : loadActive();
  if (id && !session) return Response.json({ session: null }, { status: 404 });
  return Response.json(session ? projectSession(session) : { session: null });
}
