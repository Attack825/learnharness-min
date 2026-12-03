import type { LhMessage, PendingQuestion, Phase, QuestionToolName, Session } from "./types.ts";

/**
 * Derivations over the record. Nothing here is stored: the pending question,
 * the phase and the current plan node are all READ off the transcript, so
 * they cannot disagree with it.
 */

export const QUESTION_TOOLS: readonly QuestionToolName[] = [
	"probe",
	"recall",
	"quiz",
	"explain",
	"short_answer",
	"ask_user_question",
];

/** Tools whose result terminates the turn and is never persisted. */
export const GRADED_TOOLS: readonly QuestionToolName[] = ["probe", "recall", "quiz", "explain", "short_answer"];

type Content = { type: string; id?: string; name?: string; arguments?: Record<string, unknown> };

function contentOf(m: LhMessage): Content[] {
	const c = (m as { content?: unknown }).content;
	return Array.isArray(c) ? (c as Content[]) : [];
}

export function isQuestionTool(name: string): name is QuestionToolName {
	return (QUESTION_TOOLS as readonly string[]).includes(name);
}

/** Every question call in the record, in order. */
export function questionCalls(messages: readonly LhMessage[]): { id: string; name: QuestionToolName; messageId: string }[] {
	const out: { id: string; name: QuestionToolName; messageId: string }[] = [];
	for (const m of messages) {
		if (m.role !== "assistant") continue;
		for (const part of contentOf(m)) {
			if (part.type !== "toolCall" || !part.id || !part.name || !isQuestionTool(part.name)) continue;
			out.push({ id: part.id, name: part.name, messageId: (m as { id?: string }).id ?? "" });
		}
	}
	return out;
}

/** Every tool result in the record, by toolCallId. */
export function resultsById(messages: readonly LhMessage[]): Map<string, LhMessage> {
	const out = new Map<string, LhMessage>();
	for (const m of messages) {
		if (m.role === "toolResult") out.set((m as { toolCallId: string }).toolCallId, m);
	}
	return out;
}

/**
 * THE pending question: a question call with no tool result. That absence is
 * the only truth about "waiting for the learner" — nothing is stored.
 * Errored calls do not count (the model retries those in the same turn).
 */
export function pendingQuestion(messages: readonly LhMessage[]): PendingQuestion | undefined {
	const results = resultsById(messages);
	let found: PendingQuestion | undefined;
	for (const m of messages) {
		if (m.role !== "assistant") continue;
		for (const part of contentOf(m)) {
			if (part.type !== "toolCall" || !part.id || !part.name || !isQuestionTool(part.name)) continue;
			if (results.has(part.id)) continue;
			found = {
				toolCallId: part.id,
				toolName: part.name,
				messageId: (m as { id?: string }).id ?? "",
				args: part.arguments ?? {},
			};
		}
	}
	return found;
}

/**
 * The probe is concluded when a probe_done call has a matching SUCCESSFUL
 * result. A bare call or a refused one does not count — that is what keeps
 * "the probing phase" a real state instead of a prompt-level agreement.
 */
export function hasProbeDone(messages: readonly LhMessage[]): boolean {
	const results = resultsById(messages);
	for (const m of messages) {
		if (m.role !== "assistant") continue;
		for (const part of contentOf(m)) {
			if (part.type !== "toolCall" || part.name !== "probe_done" || !part.id) continue;
			const r = results.get(part.id);
			if (r && (r as { isError?: boolean }).isError !== true) return true;
		}
	}
	return false;
}

/** The last node a teaching question tagged — the learner position on the map. */
export function currentNodeId(messages: readonly LhMessage[]): string | undefined {
	let found: string | undefined;
	for (const m of messages) {
		if (m.role !== "assistant") continue;
		for (const part of contentOf(m)) {
			if (part.type !== "toolCall" || (part.name !== "quiz" && part.name !== "explain")) continue;
			const nodeId = part.arguments?.nodeId;
			if (typeof nodeId === "string") found = nodeId;
		}
	}
	return found;
}

/** Registered node ids, in the order the map declares them. */
export function planNodesSeen(messages: readonly LhMessage[]): string[] {
	const out: string[] = [];
	for (const m of messages) {
		if (m.role !== "assistant") continue;
		for (const part of contentOf(m)) {
			if (part.type !== "toolCall" || (part.name !== "quiz" && part.name !== "explain")) continue;
			const nodeId = part.arguments?.nodeId;
			if (typeof nodeId === "string" && !out.includes(nodeId)) out.push(nodeId);
		}
	}
	return out;
}

export function phaseOf(session: Session): Phase {
	if (!hasProbeDone(session.messages)) return "probe";
	return planNodesSeen(session.messages).length ? "teach" : "plan";
}
