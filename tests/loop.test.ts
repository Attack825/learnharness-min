import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { after, describe, it } from "node:test";
import { createFauxCore, fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { parsePlan, PlanError } from "../src/plan.ts";
import { displayOrder, gradeChoice } from "../src/grade.ts";

// The store reads its directory at import time, so the temp dir must exist first.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-min-"));
process.env.LH_DATA_DIR = dataDir;

const { runTurn } = await import("../src/turn.ts");
const { loadActive, createSession } = await import("../src/store.ts");
const { pendingQuestion, hasProbeDone, phaseOf } = await import("../src/derive.ts");

after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

const OPTIONS = [
	{ label: "错误模型甲", value: "a" },
	{ label: "正确答案", value: "b" },
	{ label: "错误模型乙", value: "c" },
];

const PROBE_ARGS = {
	question: "两个独立事件同时发生，概率怎么算？",
	options: OPTIONS,
	correctAnswer: "b",
	explanation: "独立事件概率相乘。",
};

const PLAN_MERMAID = [
	"graph TD",
	"  independence[独立事件] --> multiply[概率相乘]",
	"  multiply[概率相乘] --> entropy[交叉熵]",
].join("\n");

describe("plan parser", () => {
	it("parses a chain into nodes and requires-edges", () => {
		const tree = parsePlan(PLAN_MERMAID);
		assert.deepEqual(tree.nodes.map((n) => n.id), ["independence", "multiply", "entropy"]);
		assert.deepEqual(tree.edges, [
			{ from: "independence", to: "multiply" },
			{ from: "multiply", to: "entropy" },
		]);
		assert.equal(tree.nodes.find((n) => n.id === "entropy")?.title, "交叉熵");
	});

	it("rejects a cycle", () => {
		assert.throws(() => parsePlan("graph TD\n a[A] --> b[B]\n b --> a"), PlanError);
	});

	it("rejects a bad id", () => {
		assert.throws(() => parsePlan("graph TD\n BadId[A] --> b[B]"), PlanError);
	});

	it("rejects a duplicate edge", () => {
		assert.throws(() => parsePlan("graph TD\n a[A] --> b[B]\n a --> b"), PlanError);
	});

	it("a repeated id keeps its last label (mermaid norm)", () => {
		const tree = parsePlan("graph TD\n a[First] --> b[B]\n b --> c[C]\n a[Last]");
		assert.equal(tree.nodes.find((n) => n.id === "a")?.title, "Last");
	});

	it("rejects prose that is not a graph", () => {
		assert.throws(() => parsePlan("Here is my plan: learn things."), PlanError);
	});
});

describe("grading", () => {
	it("grades by option VALUE, never by position", () => {
		const verdict = gradeChoice({ correctAnswer: "b" }, { kind: "choice", values: ["b"] }, OPTIONS);
		assert.equal(verdict.correct, true);
	});

	it("marks a wrong pick and keeps the thinking", () => {
		const verdict = gradeChoice(
			{ correctAnswer: "b", explanation: "why" },
			{ kind: "choice", values: ["c"], thinking: "我觉得要相加", confidence: 20 },
			OPTIONS,
		);
		assert.equal(verdict.correct, false);
		assert.equal(verdict.thinking, "我觉得要相加");
	});

	it("treats I do not know as a genuine gap, not a wrong guess", () => {
		const verdict = gradeChoice({ correctAnswer: "b" }, { kind: "choice", values: [], dontKnow: true }, OPTIONS);
		assert.equal(verdict.dontKnow, true);
		assert.equal(verdict.correct, false);
	});

	it("rejects an option value that was never offered", () => {
		assert.throws(() => gradeChoice({ correctAnswer: "b" }, { kind: "choice", values: ["zzz"] }, OPTIONS));
	});

	it("shuffles deterministically, so a reload never reshuffles", () => {
		const a = displayOrder(OPTIONS, "call-1").map((o) => o.value);
		const b = displayOrder(OPTIONS, "call-1").map((o) => o.value);
		assert.deepEqual(a, b);
		assert.deepEqual([...a].sort(), ["a", "b", "c"]);
	});
});

describe("the loop", () => {
	it("probe -> answer -> probe_done -> teacher plan -> quiz", async () => {
		const faux = createFauxCore({});
		faux.setResponses([
			// 1: the prober poses a graded probe. This ENDS the turn.
			fauxAssistantMessage([fauxText("先测一下你的直觉。"), fauxToolCall("probe", PROBE_ARGS, { id: "call-probe-1" })]),
			// 2: the answer comes back as the call result; the prober concludes in the same reply.
			fauxAssistantMessage([
				fauxText("边界找到了，探针结束。"),
				fauxToolCall(
					"probe_done",
					{ assessment: { strands: [{ strand: "独立性", assessment: "能推出相乘，乘法与加法的区别不稳。" }], summary: "从独立性开始。" } },
					{ id: "call-done-1" },
				),
			]),
			// 3: THE HANDOFF TURN — the teacher presents the plan. This ENDS the turn.
			fauxAssistantMessage([fauxText("这是路线。"), fauxToolCall("plan_init", { mermaid: PLAN_MERMAID }, { id: "call-plan-1" })]),
			// 4: the learner confirms; the first teach step opens with a prediction. This ENDS the turn.
			fauxAssistantMessage([
				fauxText("先猜一下。"),
				fauxToolCall(
					"quiz",
					{ type: "predict", nodeId: "entropy", question: "两事件独立时，联合概率是？", options: OPTIONS, correctAnswer: "b", explanation: "相乘。" },
					{ id: "call-quiz-1" },
				),
			]),
			// 5: the prediction comes back; the teacher teaches and checks.
			fauxAssistantMessage([
				fauxText("对的，是相乘。"),
				fauxToolCall(
					"quiz",
					{ type: "check", nodeId: "entropy", question: "那么交叉熵里的乘积来自哪里？", options: OPTIONS, correctAnswer: "b", explanation: "独立性。" },
					{ id: "call-quiz-2" },
				),
			]),
		]);

		const session = createSession("我想理解交叉熵为什么是这个形式");
		const engine = { model: faux.getModel(), streamFn: faux.streamSimple };

		// ---- turn 1: the goal. The prober asks its first question. ----
		await runTurn(session, { type: "text", text: "我想理解交叉熵为什么是这个形式" }, engine);
		assert.equal(phaseOf(session), "probe");
		const first = pendingQuestion(session.messages);
		assert.ok(first, "a question must be open");
		assert.equal(first.toolName, "probe");
		// The terminating placeholder must NOT be in the record.
		assert.equal(
			session.messages.filter((m) => m.role === "toolResult").length,
			0,
			"the question placeholder is a loop device, never a record fact",
		);

		// ---- turn 2: the answer. Probe concludes and hands off by itself. ----
		await runTurn(
			session,
			{ type: "answer", toolCallId: first.toolCallId, answer: { kind: "choice", values: ["c"], thinking: "我觉得要相加" } },
			engine,
		);
		assert.equal(hasProbeDone(session.messages), true, "the probe must be concluded");
		assert.equal(phaseOf(session), "plan", "the handoff turn runs with no user input");
		assert.ok(session.plan, "the teacher must have written the plan");
		assert.equal(session.plan.nodes.length, 3);
		assert.equal(pendingQuestion(session.messages), undefined);

		// ---- turn 3: the learner confirms; teaching begins with a prediction. ----
		await runTurn(session, { type: "text", text: "开始" }, engine);
		const quiz = pendingQuestion(session.messages);
		assert.ok(quiz);
		assert.equal(quiz.toolName, "quiz");
		assert.equal(quiz.args.type, "predict");
		assert.equal(quiz.args.nodeId, "entropy");
		assert.equal(phaseOf(session), "teach");

		// ---- turn 4: the prediction; the teacher checks. ----
		await runTurn(session, { type: "answer", toolCallId: quiz.toolCallId, answer: { kind: "choice", values: ["b"] } }, engine);
		const check = pendingQuestion(session.messages);
		assert.ok(check);
		assert.equal(check.args.type, "check");

		// The graded verdicts are durable record facts.
		// Only graded verdicts; acks (probe_done, plan_init) are results too.
		const verdicts = session.messages
			.filter((m) => m.role === "toolResult" && (m as { details?: { kind?: string } }).details?.kind)
			.map((m) => (m as { details?: { correct?: boolean; kind?: string } }).details);
		assert.equal(verdicts.length, 2);
		assert.equal(verdicts[0]?.kind, "choice");
		assert.equal(verdicts[0]?.correct, false, "the wrong prediction is recorded as wrong");
		assert.equal(verdicts[1]?.correct, true);

		// The record survives a reload: the store is the only source of state.
		const reloaded = loadActive();
		assert.ok(reloaded);
		assert.equal(reloaded.messages.length, session.messages.length);
		assert.equal(pendingQuestion(reloaded.messages)?.args.type, "check");
	});

	it("surfaces a provider failure instead of saving a blank reply", async () => {
		const faux = createFauxCore({});
		faux.setResponses([
			fauxAssistantMessage("", { stopReason: "error", errorMessage: "provider exploded" }),
		]);
		const session = createSession("目标");
		const engine = { model: faux.getModel(), streamFn: faux.streamSimple };
		await assert.rejects(() => runTurn(session, { type: "text", text: "开始" }, engine), /provider exploded/);

		// Write-ahead keeps what the learner said; the unusable reply is dropped.
		const reloaded = loadActive();
		assert.ok(reloaded);
		assert.equal(reloaded.messages.filter((m) => m.role === "assistant").length, 0);
		assert.equal(reloaded.messages.filter((m) => m.role === "user").length, 1);
	});

it("a stale answer is refused instead of appending a second result", async () => {
		const faux = createFauxCore({});
		faux.setResponses([fauxAssistantMessage([fauxToolCall("probe", PROBE_ARGS, { id: "call-x" })])]);
		const session = createSession("目标");
		const engine = { model: faux.getModel(), streamFn: faux.streamSimple };
		await runTurn(session, { type: "text", text: "开始" }, engine);
		await assert.rejects(
			() => runTurn(session, { type: "answer", toolCallId: "call-wrong", answer: { kind: "choice", values: ["b"] } }, engine),
			/is no longer the open one/,
		);
	});
});