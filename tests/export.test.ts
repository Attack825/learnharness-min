import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-min-export-"));
process.env.LH_DATA_DIR = dataDir;

const { exportFilename, toMarkdown } = await import("../src/export.ts");

after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

const OPTIONS = [
	{ label: "错误模型", value: "a" },
	{ label: "正确答案", value: "b" },
];

function session() {
	return {
		id: "sess-1",
		goal: "黎曼猜想 / 零点",
		createdAt: "2026-12-02T05:43:52.489Z",
		updatedAt: "2026-12-02T06:00:00.000Z",
		plan: {
			nodes: [{ id: "a", title: "起点" }, { id: "b", title: "终点" }],
			edges: [{ from: "a", to: "b" }],
			mermaid: "graph TD\n  a[起点] --> b[终点]",
		},
		messages: [
			{ id: "m1", role: "user", content: "黎曼猜想", timestamp: 1 },
			{
				id: "m2",
				role: "assistant",
				content: [
					{ type: "text", text: "先测一下。" },
					{
						type: "toolCall",
						id: "call-1",
						name: "probe",
						arguments: { question: "零点在哪条线上？", options: OPTIONS, correctAnswer: "b", explanation: "临界线。" },
					},
				],
			},
			{
				id: "m3",
				role: "toolResult",
				toolCallId: "call-1",
				toolName: "probe",
				content: [{ type: "text", text: "ok" }],
				isError: false,
				details: {
					kind: "choice",
					dontKnow: false,
					values: ["b"],
					letters: ["B"],
					confidence: 80,
					thinking: "因为对称。",
					correct: true,
					correctAnswer: "b",
					explanation: "临界线。",
				},
				timestamp: 3,
			},
			{
				id: "m4",
				role: "assistant",
				content: [{ type: "toolCall", id: "call-2", name: "plan_init", arguments: { mermaid: "graph TD\n  a[起点] --> b[终点]" } }],
			},
		],
	};
}

describe("markdown export", () => {
	it("carries the goal, the transcript, the verdict and the plan", () => {
		const md = toMarkdown(session() as never);
		assert.match(md, /^# 黎曼猜想 \/ 零点/);
		assert.match(md, /黎曼猜想/);
		assert.match(md, /先测一下。/);
		assert.match(md, /### 探针/);
		assert.match(md, /临界线。/);
		assert.match(md, /你的回答/);
		assert.match(md, /因为对称。/);
		assert.match(md, /信心.*80/);
		assert.match(md, /```mermaid/);
		assert.match(md, /graph TD/);
	});

	it("names the file from the goal and the date, without path characters", () => {
		const name = exportFilename(session() as never, "md");
		assert.equal(name, "黎曼猜想-零点-2026-12-02.md");
		assert.doesNotMatch(name, /[\\/:*?"<>|]/);
	});
});
