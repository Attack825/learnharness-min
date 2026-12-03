import { loadActive } from "@/src/store.ts";
import { projectSession } from "@/src/view.ts";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const session = loadActive();
  return Response.json(session ? projectSession(session) : { session: null });
}
