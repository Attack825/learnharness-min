import type { ChoiceAnswer, FreeAnswer, QuestionOption, Verdict } from "./types.ts";

/**
 * Grading — pure, deterministic, no I/O.
 *
 * Two disciplines from the doctrine live here as code rather than prose:
 *
 *  1. Options are shuffled for DISPLAY only. A submission carries option
 *     VALUES, never display positions or labels, so grading never has to
 *     invert a shuffle and the record stays readable after any UI change.
 *  2. A wrong choice is not a verdict, it is data: every field of the
 *     submission (letters seen, confidence, thinking) is kept so the next
 *     turn can diagnose which wrong model produced it.
 */

export class BadAnswer extends Error {}

const LETTERS = "ABCDEFGH";

/** Display letters, in the order the learner will actually see them. */
export function lettersFor(count: number): string[] {
	return LETTERS.slice(0, count).split("");
}

/** Deterministic per-question shuffle (FNV-1a seed -> xorshift -> Fisher-Yates).
 *  Same question always displays the same order, so a reload never reshuffles.
 *  The option the learner sees first must not be a tell. */
export function displayOrder(options: readonly QuestionOption[], seed: string): QuestionOption[] {
	let h = 0x811c9dc5;
	for (let i = 0; i < seed.length; i++) {
		h ^= seed.charCodeAt(i);
		h = Math.imul(h, 0x01000193) >>> 0;
	}
	const next = () => {
		h ^= h << 13; h >>>= 0;
		h ^= h >>> 17;
		h ^= h << 5; h >>>= 0;
		return h;
	};
	const out = [...options];
	for (let i = out.length - 1; i > 0; i--) {
		const j = next() % (i + 1);
		[out[i], out[j]] = [out[j], out[i]];
	}
	return out;
}

export interface ChoiceQuestionArgs {
	correctAnswer: string;
	explanation?: string;
}

/** Grade a multiple-choice submission. Single-select in v1. */
export function gradeChoice(
	args: ChoiceQuestionArgs,
	answer: ChoiceAnswer,
	options: readonly QuestionOption[],
): Extract<Verdict, { kind: "choice" }> {
	const valid = new Set(options.map((o) => o.value));
	const values = answer.dontKnow ? [] : [...answer.values];
	for (const v of values) {
		if (!valid.has(v)) throw new BadAnswer("Unknown option value: " + v);
	}
	if (!answer.dontKnow && values.length !== 1) {
		throw new BadAnswer("Select exactly one option, or mark that you do not know.");
	}
	return {
		kind: "choice",
		dontKnow: answer.dontKnow === true,
		values,
		letters: [...(answer.letters ?? [])],
		...(answer.thinking ? { thinking: answer.thinking } : {}),
		...(answer.thinkingWhileReading ? { thinkingWhileReading: answer.thinkingWhileReading } : {}),
		...(typeof answer.confidence === "number" ? { confidence: answer.confidence } : {}),
		correct: !answer.dontKnow && values[0] === args.correctAnswer,
		correctAnswer: args.correctAnswer,
		...(args.explanation ? { explanation: args.explanation } : {}),
	};
}

/** A free-recall submission: never auto-graded. The committed answer is
 *  revealed on submit and the MODEL grades the words on the next turn. */
export function gradeFree(
	args: { correctAnswer: string; mustInclude?: string[] },
	answer: FreeAnswer,
): Extract<Verdict, { kind: "free" }> {
	const text = answer.text.trim();
	if (!text) throw new BadAnswer("The answer is empty.");
	return {
		kind: "free",
		text,
		...(answer.thinking ? { thinking: answer.thinking } : {}),
		...(answer.thinkingWhileReading ? { thinkingWhileReading: answer.thinkingWhileReading } : {}),
		correctAnswer: args.correctAnswer,
		...(args.mustInclude?.length ? { mustInclude: args.mustInclude } : {}),
	};
}

/** ask_user_question: no right answer, just the learner words. */
export function gradeOpen(answer: FreeAnswer): Extract<Verdict, { kind: "open" }> {
	return { kind: "open", text: answer.text.trim() };
}
