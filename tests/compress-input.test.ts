import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { createFauxCore, fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-min-compress-"));
process.env.LH_DATA_DIR = dataDir;

const { runTurn } = await import("../src/turn.ts");
const { createSession } = await import("../src/store.ts");
const { pendingQuestion } = await import("../src/derive.ts");

after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

describe("压缩自测 button", () => {
  it("records an app-authored request and poses a compression", async () => {
    const faux = createFauxCore({});
    faux.setResponses([
      fauxAssistantMessage([
        fauxText("好，考你一下。"),
        fauxToolCall(
          "compress",
          {
            nodeId: "line",
            prompt: "把从欧拉乘积到临界线压成一句。",
            reference: "乘积把素数写进 ζ，延拓让零点可谈论，零点位置编码误差。",
            mustInclude: ["乘积把素数写进 ζ", "延拓让零点可谈论", "零点位置编码误差"],
          },
          { id: "comp-1" },
        ),
      ]),
    ]);

    const session = createSession("黎曼猜想");
    // The compression tool is a TEACHER tool: the probe must be concluded or
    // this turn would run the prober, which has no `compress` to call.
    session.messages = [
      { id: "u1", role: "user", content: "黎曼猜想", timestamp: 1 },
      {
        id: "a1",
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "pd-1",
            name: "probe_done",
            arguments: { assessment: { strands: [{ strand: "级数", assessment: "能推" }] } },
          },
        ],
        stopReason: "stop",
        timestamp: 2,
      },
      {
        id: "t1",
        role: "toolResult",
        toolCallId: "pd-1",
        toolName: "probe_done",
        content: [{ type: "text", text: "ok" }],
        details: { ok: true },
        isError: false,
        timestamp: 3,
      },
    ] as never;
    session.plan = {
      nodes: [{ id: "line", title: "临界线" }],
      edges: [],
      mermaid: "graph TD line[临界线]",
    };

    await runTurn(session, { type: "compress" }, { model: faux.getModel(), streamFn: faux.streamSimple });

    const request = [...session.messages].reverse().find((m) => m.role === "user");
    assert.ok(request);
    assert.match(String((request as { content: string }).content), /〔压缩自测〕/);

    const pending = pendingQuestion(session.messages);
    assert.ok(pending);
    assert.equal(pending.toolName, "compress");
    assert.deepEqual(pending.args.mustInclude, ["乘积把素数写进 ζ", "延拓让零点可谈论", "零点位置编码误差"]);
  });
});