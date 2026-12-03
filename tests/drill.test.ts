import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { createFauxCore, fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-min-drill-"));
process.env.LH_DATA_DIR = dataDir;

const { runTurn } = await import("../src/turn.ts");
const { createSession, findDrill, createDrill, loadSession } = await import("../src/store.ts");
const { pendingQuestion } = await import("../src/derive.ts");
const drillRoute = await import("../app/api/chat/[id]/drill/route.ts");
const sessionsRoute = await import("../app/api/sessions/route.ts");

after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

describe("short-answer drill", () => {
  it("is a separate record linked to the lesson", async () => {
    const lesson = createSession("黎曼猜想");
    const res = await drillRoute.POST(new Request("http://test", { method: "POST" }), {
      params: Promise.resolve({ id: lesson.id }),
    });
    const body = (await res.json()) as { drillId: string; resumed: boolean };
    assert.ok(body.drillId);
    assert.equal(body.resumed, false);

    const drill = loadSession(body.drillId);
    assert.ok(drill);
    assert.equal(drill.kind, "drill");
    assert.equal(drill.originChatId, lesson.id);
    assert.notEqual(drill.id, lesson.id);

    // resuming returns the same one instead of piling up records
    const again = (await (
      await drillRoute.POST(new Request("http://test", { method: "POST" }), {
        params: Promise.resolve({ id: lesson.id }),
      })
    ).json()) as { drillId: string; resumed: boolean };
    assert.equal(again.drillId, body.drillId);
    assert.equal(again.resumed, true);

    // and it never appears in the teaching list
    const list = (await (await sessionsRoute.GET()).json()) as { sessions: { id: string }[] };
    assert.ok(!list.sessions.some((s) => s.id === body.drillId));
    assert.ok(findDrill(lesson.id));
  });

  it("runs the loop in its own record and leaves the lesson untouched", async () => {
    const lesson = createSession("黎曼猜想");
    const before = loadSession(lesson.id)!.messages.length;
    const drill = createDrill(lesson.id)!;

    const faux = createFauxCore({});
    faux.setResponses([
      fauxAssistantMessage([
        fauxText("第一题。"),
        fauxToolCall(
          "short_answer",
          {
            question: "为什么零点必须落在临界线上？",
            reference: "函数方程把 s 与 1-s 配对，零点成对出现。",
            mustInclude: ["函数方程", "配对"],
          },
          { id: "sa-1" },
        ),
      ]),
    ]);

    await runTurn(drill, { type: "text", text: "开始出题。" }, {
      model: faux.getModel(),
      streamFn: faux.streamSimple,
    });

    const pending = pendingQuestion(drill.messages);
    assert.ok(pending);
    assert.equal(pending.toolName, "short_answer");
    assert.deepEqual(pending.args.mustInclude, ["函数方程", "配对"]);

    // the teaching record did not gain a single message
    assert.equal(loadSession(lesson.id)!.messages.length, before);
  });
});
