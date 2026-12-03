import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { createFauxCore } from "@earendil-works/pi-ai";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-min-rewind-"));
process.env.LH_DATA_DIR = dataDir;

const { saveSession, loadSession, createSession } = await import("../src/store.ts");
const { pendingQuestion } = await import("../src/derive.ts");
const rewindRoute = await import("../app/api/sessions/[id]/rewind/route.ts");

after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

function seed() {
  const session = createSession("黎曼猜想");
  session.messages = [
    { id: "u1", role: "user", content: "黎曼猜想", timestamp: 1 },
    {
      id: "a1",
      role: "assistant",
      content: [{ type: "toolCall", id: "q1", name: "probe", arguments: { question: "零点在哪？", options: [] } }],
      stopReason: "stop",
      timestamp: 2,
    },
    {
      id: "t1",
      role: "toolResult",
      toolCallId: "q1",
      toolName: "probe",
      content: [{ type: "text", text: "answered" }],
      details: { kind: "choice", values: ["b"], letters: ["B"], correct: true, correctAnswer: "b", dontKnow: false },
      isError: false,
      timestamp: 3,
    },
    { id: "a2", role: "assistant", content: [{ type: "text", text: "老师对答案的回应" }], stopReason: "stop", timestamp: 4 },
  ] as never;
  saveSession(session);
  return session;
}

const call = (id: string, body: unknown) =>
  rewindRoute.POST(
    new Request("http://test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );

describe("rewind", () => {
  it("drops the answer and everything after it, reopening the question", async () => {
    const session = seed();
    const res = await call(session.id, { toolCallId: "q1" });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { removed: number };
    assert.equal(body.removed, 2, "the answer plus the teacher's reaction");

    const reloaded = loadSession(session.id);
    assert.ok(reloaded);
    assert.deepEqual(reloaded.messages.map((m) => m.id), ["u1", "a1"]);
    const pending = pendingQuestion(reloaded.messages);
    assert.equal(pending?.toolCallId, "q1", "the question is open again");
  });

  it("refuses an unknown answer", async () => {
    const session = seed();
    const res = await call(session.id, { toolCallId: "nope" });
    assert.equal(res.status, 404);
  });

  it("requires a toolCallId", async () => {
    const session = seed();
    const res = await call(session.id, {});
    assert.equal(res.status, 400);
  });
});
