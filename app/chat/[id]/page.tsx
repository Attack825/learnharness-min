import { notFound } from "next/navigation";

import { App } from "@/components/app";
import { loadSession } from "@/src/store.ts";

export const dynamic = "force-dynamic";

/** One conversation, one address. A bad id is a 404, not a redirect. */
export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!loadSession(id)) notFound();
  return <App sessionId={id} />;
}
