import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { JsonValue, ToolResultMessage } from "@earendil-works/pi-ai";
import { buildAgent, type Engine } from "./agent.ts";
import { hasProbeDone, isQuestionTool, pendingQuestion } from "./derive.ts";
import { BadAnswer, gradeChoice, gradeFree, gradeOpen } from "./grade.ts";
import { saveSession, stamp } from "./store.ts";
import type { Answer, ChatInput, LhMessage, PendingQuestion, QuestionOption, Session, Verdict } from "./types.ts";

/**
 * ONE TURN. A turn is the whole lifecycle of a single learner input:
 *
 *   input -> (append) -> build the agent for this record -> run -> persist
 *
 * Three invariants hold it together, and every one of them is a decision,
 * not an accident:
 *
 *  1. The record IS the agent state. A turn never reconstructs context — it
 *     assigns the saved messages and continues.
 *  2. A question ends the turn. Its result is a terminating placeholder that
 *     is never persisted, so "waiting for the learner" has exactly one truth:
 *     a question call with no result.
 *  3. An answer is that call result. The learner reply re-enters as the tool
 *     result of the call it answers, so the next turn is an ordinary agent
 *     continuation with no special channel.
 */

export interface TurnHooks {
	onEvent?(event: unknown): void;
	/** Set false to keep a probe_done from auto-starting the teacher. */
	autoHandoff?: boolean;
}

/**
 * The learner pressed 压缩自测. The record needs a user message to answer (pi
 * will not continue from an assistant tail), and it must be the APP's words:
 * this is a check he asked for, not a new direction for the lesson. The
 * doctrine reads this exact tag.
 */
export const COMPRESS_REQUEST_TEXT =
	"〔压缩自测〕就到现在为止的内容，出一道压缩题考我。判完直接回到原来的计划，不要改变它。";

export class TurnRejected extends Error {
	constructor(
		message: string,
		readonly status: number,
	) {
		super(message);
	}
}

function textContent(text: string) {
	return [{ type: "text" as const, text }];
}

function optionLabels(args: Record<string, unknown>): Map<string, string> {
	const out = new Map<string, string>();
	const options = (args.options ?? []) as QuestionOption[];
	for (const o of options) if (typeof o?.value === "string" && typeof o?.label === "string") out.set(o.value, o.label);
	return out;
}

/** What the MODEL reads back. Lean on purpose: it wrote the options and the
 *  explanation, so echoing them back only burns context. The signals it does
 *  not already have are here: what was picked, whether it was right, the
 *  confidence, and the reasoning in the learner own words. */
function answerText(pending: PendingQuestion, verdict: Verdict): string {
	if (verdict.kind === "choice") {
		const labels = optionLabels(pending.args);
		const picked = verdict.dontKnow
			? "I do not know (declined to guess)"
			: verdict.values.map((v) => (labels.get(v) ?? v) + " [" + v + "]").join(", ");
		const lines = [
			"The learner answered: " + picked + ".",
			"Verdict: " + (verdict.dontKnow ? "declined" : verdict.correct ? "correct" : "WRONG") + ".",
		];
		if (typeof verdict.confidence === "number") lines.push("Confidence: " + verdict.confidence + "/100.");
		if (verdict.thinking) lines.push("His thinking: " + JSON.stringify(verdict.thinking));
		if (verdict.thinkingWhileReading) lines.push("His thoughts while reading: " + JSON.stringify(verdict.thinkingWhileReading));
		return lines.join("\n");
	}
	if (verdict.kind === "free") {
		const lines = ["The learner answer: " + JSON.stringify(verdict.text)];
		if (verdict.mustInclude?.length) {
			lines.push("A correct compression must contain: " + verdict.mustInclude.map((piece) => JSON.stringify(piece)).join("; "));
			lines.push("Grade by MEANING: same structure, different wording is correct; matched phrases that drop a piece are not.");
		}
		if (verdict.thinking) lines.push("His thinking: " + JSON.stringify(verdict.thinking));
		if (verdict.thinkingWhileReading) lines.push("His thoughts while reading: " + JSON.stringify(verdict.thinkingWhileReading));
		lines.push("The committed answer was: " + JSON.stringify(verdict.correctAnswer));
		lines.push("Grade his words strictly against that commitment.");
		return lines.join("\n");
	}
	return "The learner answered: " + JSON.stringify(verdict.text);
}

function answerResult(pending: PendingQuestion, answer: Answer): ToolResultMessage {
	let verdict: Verdict;
	try {
		if (pending.toolName === "ask_user_question") {
			if (answer.kind !== "free") throw new BadAnswer("This question takes a free-text answer.");
			verdict = gradeOpen(answer);
		} else if (pending.toolName === "recall" || pending.toolName === "explain" || pending.toolName === "compress") {
			if (answer.kind !== "free") throw new BadAnswer("This question takes a free-text answer.");
			if (pending.toolName === "compress") {
				const must = Array.isArray(pending.args.mustInclude)
					? pending.args.mustInclude.map((item) => String(item)).filter(Boolean)
					: [];
				verdict = gradeFree({ correctAnswer: String(pending.args.reference ?? ""), mustInclude: must }, answer);
			} else {
				verdict = gradeFree({ correctAnswer: String(pending.args.correctAnswer ?? "") }, answer);
			}
		} else {
			if (answer.kind !== "choice") throw new BadAnswer("This question takes a choice.");
			verdict = gradeChoice(
				{
					correctAnswer: String(pending.args.correctAnswer ?? ""),
					...(typeof pending.args.explanation === "string" ? { explanation: pending.args.explanation } : {}),
				},
				answer,
				(pending.args.options ?? []) as QuestionOption[],
			);
		}
	} catch (err) {
		if (err instanceof BadAnswer) throw new TurnRejected(err.message, 400);
		throw err;
	}
	return {
		role: "toolResult",
		toolCallId: pending.toolCallId,
		toolName: pending.toolName,
		content: textContent(answerText(pending, verdict)),
		details: verdict as unknown as JsonValue,
		isError: false,
		timestamp: Date.now(),
	};
}

/** A question placeholder: terminating, synthetic, never a record fact. The
 *  null `details` is the marker (the real answer always carries a verdict). */
function isPlaceholder(m: AgentMessage): boolean {
	const r = m as ToolResultMessage;
	return r.role === "toolResult" && isQuestionTool(r.toolName) && r.isError !== true && (r.details ?? null) === null;
}

/**
 * Persist the turn. Identity, not index, decides what is new: every persisted
 * message carries an id and pi messages never do, so "no id" is exactly "this
 * turn produced it". That survives pi prepending its system message, which
 * shifts every index by one.
 *
 * Two things are dropped here, for different reasons: the system header (it
 * belongs to the phase that built this agent, and the next turn rebuilds a
 * different one) and the question placeholder (a loop device, not a fact).
 */
export function persistTurn(session: Session, all: readonly AgentMessage[]): LhMessage[] {
	const fresh: LhMessage[] = [];
	for (const m of all) {
		if (m.role === "system") continue;
		if ((m as LhMessage).id) continue;
		if (isPlaceholder(m)) continue;
		fresh.push(stamp(m as LhMessage));
	}
	session.messages = [...session.messages, ...fresh];
	return fresh;
}

/**
 * Why a run produced nothing usable. pi records a provider failure as a normal
 * assistant message with stopReason "error" — persist that and the learner sees
 * an empty transcript and no reason. Silence is the worst failure mode here:
 * every failed turn must say what went wrong.
 */
function turnFailure(messages: readonly AgentMessage[]): string | undefined {
	const last = messages[messages.length - 1];
	if (!last || last.role !== "assistant") return undefined;
	const m = last as { stopReason?: string; errorMessage?: string; content?: unknown };
	if (m.stopReason === "error") {
		return "模型调用失败：" + (m.errorMessage || "provider 没有返回错误信息") +
			"。检查 ANTHROPIC_API_KEY（或你所用 provider 的 key）与 LH_PROVIDER / LH_MODEL 是否匹配。";
	}
	if (m.stopReason === "aborted") return "回合被中止了。";
	const parts = Array.isArray(m.content) ? m.content : [];
	const hasText = parts.some((p) => (p as { type?: string }).type === "text" && String((p as { text?: string }).text ?? "").trim());
	const hasCall = parts.some((p) => (p as { type?: string }).type === "toolCall");
	if (!hasText && !hasCall) return "模型返回了空回复。重试一次；如果每次都这样，多半是 provider 配置或额度问题。";
	return undefined;
}

async function runOnce(session: Session, input: ChatInput | undefined, engine: Engine, hooks: TurnHooks): Promise<void> {
	if (input?.type === "text") {
		const text = input.text.trim();
		if (!text) throw new TurnRejected("The message is empty.", 400);
		session.messages = [...session.messages, stamp({ role: "user", content: text, timestamp: Date.now() } as LhMessage)];
	} else if (input?.type === "compress") {
		session.messages = [
			...session.messages,
			stamp({ role: "user", content: COMPRESS_REQUEST_TEXT, timestamp: Date.now() } as LhMessage),
		];
	} else if (input?.type === "answer") {
		const pending = pendingQuestion(session.messages);
		if (!pending) throw new TurnRejected("There is no open question to answer.", 409);
		if (pending.toolCallId !== input.toolCallId) {
			throw new TurnRejected("That question is no longer the open one — reload and answer the current question.", 409);
		}
		session.messages = [...session.messages, stamp(answerResult(pending, input.answer) as unknown as LhMessage)];
	}

	// Write-ahead (the original's rule too): the input is durable before inference,
	// so a failed turn never loses what the learner typed or answered.
	if (input) saveSession(session);

	const { agent } = buildAgent(session, engine);
	const unsubscribe = agent.subscribe((event) => hooks.onEvent?.(event));
	try {
		await agent.continue();
	} finally {
		unsubscribe();
	}
	const failure = turnFailure(agent.state.messages);
	if (failure) {
		// Keep the input, drop the unusable reply: the record stays honest and a
		// retry starts from the same state.
		throw new TurnRejected(failure, 502);
	}

	persistTurn(session, agent.state.messages);
	saveSession(session);
}

/**
 * Public entry: one learner input, including the automatic probe-to-teach
 * handoff. The handoff is the original wake pipeline in miniature — when a
 * turn concludes the probe, the teacher starts immediately, with no new user
 * input, so the learner experiences assessment and plan as one continuous
 * flow. The turn it starts is an ordinary continuation: the probe_done ack is
 * already the tail tool result.
 */
export async function runTurn(session: Session, input: ChatInput | undefined, engine: Engine, hooks: TurnHooks = {}): Promise<void> {
	const wasProbed = hasProbeDone(session.messages);
	await runOnce(session, input, engine, hooks);
	if (hooks.autoHandoff !== false && !wasProbed && hasProbeDone(session.messages)) {
		await runOnce(session, undefined, engine, hooks);
	}
}
