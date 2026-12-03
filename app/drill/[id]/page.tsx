import { notFound, redirect } from "next/navigation";

import { Drill } from "@/components/drill";
import { loadSession } from "@/src/store.ts";
import { projectSession } from "@/src/view.ts";

export const dynamic = "force-dynamic";

/** A drill has its own address, separate from the lesson it practices. */
export default async function DrillPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = loadSession(id);
  if (!session) notFound();
  if (session.kind !== "drill" || !session.originChatId) redirect("/chat/" + id);
  return <Drill sessionId={id} originChatId={session.originChatId} initialView={projectSession(session)} />;
}
