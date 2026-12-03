import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { after, before, describe, it } from "node:test";
import { createFauxCore, fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-min-http-"));
process.env.LH_DATA_DIR = dataDir;

const { engineOverride } = await import("../src/config.ts");
const sessionsRoute = await import("../app/api/sessions/route.ts");
const sessionRoute = await import("../app/api/session/route.ts");
const sessionDeleteRoute = await import("../app/api/sessions/[id]/route.ts");
const sessionSelectRoute = await import("../app/api/sessions/[id]/select/route.ts");
const chatRoute = await import("../app/api/chat/route.ts");
const streamRoute = await import("../app/api/stream/route.ts");

const OPTIONS = [
	{ label: "错误选项", value: "a" },
	{ label: "正确选项", value: "b" },
];

let faux: ReturnType<typeof createFauxCore>;

before(() => {
	faux = createFauxCore({});
	faux.setResponses([
		fauxAssistantMessage([
			fauxText("先测一下。"),
			fauxToolCall("probe", { question: "题目", options: OPTIONS, correctAnswer: "b", explanation: "因为。" }, { id: "call-1" }),
		]),
	]);
	engineOverride.current = { model: faux.getModel(), streamFn: faux.streamSimple };
});

after(() => {
	fs.rmSync(dataDir, { recursive: true, force: true });
});

const chat = (input: unknown) =>
	chatRoute.POST(
		new Request("http://test/api/chat", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ input }),
		}),
	);

const params = (id: string) => ({ params: Promise.resolve({ id }) });

describe("route handlers", () => {
	it("starts with no session, then creates one from the first goal", async () => {
		const empty = await (await sessionRoute.GET(new Request("http://test/api/session"))).json();
		assert.equal(empty.session, null);

		const created = await chat({ type: "text", text: "我想理解交叉熵" });
		assert.equal(created.status, 200);

		const view = await (await sessionRoute.GET(new Request("http://test/api/session"))).json();
		assert.equal(view.session.goal, "我想理解交叉熵");
		assert.equal(view.phase, "probe");
		assert.ok(view.pending, "a question must be open");
		assert.equal(view.pending.toolName, "probe");
		assert.deepEqual(view.pending.letters, ["A", "B"]);
		const question = view.entries.find((e: { kind: string }) => e.kind === "question");
		assert.equal(question.answered, null);
	});

	it("refuses a stale toolCallId", async () => {
		const res = await chat({ type: "answer", toolCallId: "not-the-open-one", answer: { kind: "choice", values: ["b"] } });
		assert.equal(res.status, 409);
	});

	it("refuses a malformed input", async () => {
		const res = await chat({ type: "nonsense" });
		assert.equal(res.status, 400);
	});

	it("lists, starts, switches and deletes conversations", async () => {
		const first = await (await sessionRoute.GET(new Request("http://test/api/session"))).json();
		const firstId = first.session.id;

		const created = await (
			await sessionsRoute.POST(
				new Request("http://test/api/sessions", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ goal: "傅里叶变换" }),
				}),
			)
		).json();
		assert.ok(created.sessionId);

		let list = await (await sessionsRoute.GET()).json();
		assert.equal(list.activeId, created.sessionId);
		assert.equal(list.sessions.length, 2);
		assert.equal(list.sessions[0].id, created.sessionId);
		assert.equal(list.sessions.find((s: { id: string }) => s.id === firstId).waiting, true);

		const selected = await sessionSelectRoute.POST(new Request("http://test"), params(firstId));
		assert.equal(selected.status, 200);
		list = await (await sessionsRoute.GET()).json();
		assert.equal(list.activeId, firstId);

		const removed = await sessionDeleteRoute.DELETE(new Request("http://test"), params(firstId));
		assert.equal(removed.status, 200);
		list = await (await sessionsRoute.GET()).json();
		assert.equal(list.sessions.length, 1);
		assert.equal(list.activeId, created.sessionId);
	});

	it("refuses to start a conversation without a goal", async () => {
		const res = await sessionsRoute.POST(
			new Request("http://test/api/sessions", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ goal: "   " }),
			}),
		);
		assert.equal(res.status, 400);
	});

	it("serves a live stream", async () => {
		const res = await streamRoute.GET();
		assert.match(res.headers.get("content-type") ?? "", /text\/event-stream/);
		const reader = res.body!.getReader();
		const first = await reader.read();
		assert.match(new TextDecoder().decode(first.value), /connected/);
		await reader.cancel();
	});
});