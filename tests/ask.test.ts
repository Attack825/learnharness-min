import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { askOptionProblems, askUserQuestionTool } from "../src/tools.ts";

/**
 * The ask contract, pinned the way the original pins it: option sanity runs at
 * the tool-call boundary, so an unusable question never reaches the learner —
 * the problems come back as a tool error and the model retries.
 */

describe("ask_user_question", () => {
	it("accepts distinct labels", () => {
		assert.deepEqual(askOptionProblems([{ label: "大局概览" }, { label: "技术细节" }]), []);
	});

	it("rejects an empty label", () => {
		assert.equal(askOptionProblems([{ label: "  " }, { label: "b" }]).length, 1);
	});

	it("rejects two options that resolve to the same value", () => {
		const problems = askOptionProblems([{ label: "a" }, { label: "a" }]);
		assert.equal(problems.length, 1);
		assert.match(problems[0], /distinct/);

		// value wins over label, and is trimmed — exactly how grading keys them.
		assert.equal(askOptionProblems([{ label: "x", value: "a" }, { label: "y", value: "a" }]).length, 1);
		assert.deepEqual(askOptionProblems([{ label: "x", value: "a" }, { label: "y", value: " b " }]), []);
	});

	it("returns a terminating placeholder for a valid call", async () => {
		const result = await askUserQuestionTool().execute("call-1", {
			question: "你想从哪个角度进入？",
			details: "不知道就选第一个。",
			options: [{ label: "大局概览" }, { label: "技术细节" }],
		});
		assert.equal(result.terminate, true);
		assert.equal(result.details, null);
	});

	it("returns an error result instead of posing a malformed question", async () => {
		const result = await askUserQuestionTool().execute("call-2", {
			question: "?",
			options: [{ label: "same" }, { label: "same" }],
		});
		assert.equal(result.isError, true);
		assert.equal(result.terminate, undefined);
	});
});
