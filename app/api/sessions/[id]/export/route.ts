import { exportFilename, toMarkdown } from "@/src/export.ts";
import { loadSession } from "@/src/store.ts";

/** HTTP headers are ByteStrings; a Chinese goal cannot ride in `filename="…"`.
 *  RFC 5987: an ASCII fallback plus the real UTF-8 name. */
function disposition(name: string): string {
	const ascii = name.replace(/[^\x20-\x7e]/g, "_");
	return 'attachment; filename="' + ascii + '"; filename*=UTF-8\'\'' + encodeURIComponent(name);
}

export const dynamic = "force-dynamic";

/**
 * Export one conversation.
 *
 *   ?format=md    a readable document (default) — the same projection the page
 *                 renders, so the file cannot disagree with what was on screen
 *   ?format=json  the raw record (messages + plan), for anything downstream
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  const session = loadSession(id);
  if (!session) return Response.json({ error: "No such conversation." }, { status: 404 });

  const format = new URL(request.url).searchParams.get("format") ?? "md";

  if (format === "json") {
    return new Response(JSON.stringify(session, null, 2), {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": disposition(exportFilename(session, "json")),
        "cache-control": "no-store",
      },
    });
  }

  return new Response(toMarkdown(session), {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "content-disposition": disposition(exportFilename(session, "md")),
      "cache-control": "no-store",
    },
  });
}
