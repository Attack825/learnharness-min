/**
 * The SSE fan-out. It MUST live on globalThis: Next compiles each route as its
 * own entry, so a module-level Set is a different Set in the chat route and in
 * the stream route — the chat would broadcast into an empty registry and the
 * page would never see progress. (The original app learned this the same way
 * with its turn-liveness registry.)
 */
type Subscriber = (payload: unknown) => void;

interface Bus {
  subscribers: Set<Subscriber>;
  busy: boolean;
}

const KEY = Symbol.for("learnharness-min.stream-bus");

function bus(): Bus {
  const root = globalThis as unknown as Record<symbol, Bus | undefined>;
  let current = root[KEY];
  if (!current) {
    current = { subscribers: new Set(), busy: false };
    root[KEY] = current;
  }
  return current;
}

export function subscribe(fn: Subscriber): () => void {
  const { subscribers } = bus();
  subscribers.add(fn);
  return () => subscribers.delete(fn);
}

export function broadcast(payload: unknown): void {
  for (const fn of bus().subscribers) {
    try {
      fn(payload);
    } catch {
      bus().subscribers.delete(fn);
    }
  }
}

export function isBusy(): boolean {
  return bus().busy;
}

export function setBusy(value: boolean): void {
  bus().busy = value;
}

export function deltaOf(event: unknown): string | undefined {
  const e = event as { type?: string; assistantMessageEvent?: { type?: string; delta?: string } };
  if (e?.type !== "message_update") return undefined;
  const inner = e.assistantMessageEvent;
  if (inner?.type === "text_delta" && typeof inner.delta === "string") return inner.delta;
  return undefined;
}
