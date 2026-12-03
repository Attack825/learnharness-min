import { notFound } from "next/navigation";

import { App } from "@/components/app";
import { loadSession } from "@/src/store.ts";
import { projectSession } from "@/src/view.ts";

export const dynamic = "force-dynamic";

/**
 * One conversation, one address.
 *
 * The projection is rendered HERE and passed down as `initialView`: the first
 * paint already carries the transcript. Without it every switch showed an empty
 * shell for as long as the client needed to fetch and parse the record — which
 * is exactly what "switching feels laggy" was.
 */
export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = loadSession(id);
  if (!session) notFound();
  return <App sessionId={id} initialView={projectSession(session)} />;
}
