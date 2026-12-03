import { subscribe } from "./bus.ts";

export const dynamic = "force-dynamic";

/** Live progress only. The canonical state is fetched from /api/session. */
export async function GET(): Promise<Response> {
  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | undefined;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (text: string) => {
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          /* the client went away; cancel() owns the cleanup */
        }
      };
      send(": connected\n\n");
      unsubscribe = subscribe((payload) => send("data: " + JSON.stringify(payload) + "\n\n"));
    },
    cancel() {
      unsubscribe?.();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
