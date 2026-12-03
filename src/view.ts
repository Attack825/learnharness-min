import { currentNodeId, isQuestionTool, pendingQuestion, phaseOf, planNodesSeen, resultsById } from "./derive.ts";
import { displayOrder, lettersFor } from "./grade.ts";
import type { LhMessage, QuestionOption, Session, Verdict } from "./types.ts";

/**
 * The client view: the record projected into exactly the shapes the page
 * renders. The browser never re-derives state (no phase logic, no pending
 * detection, no shuffle) so there is one implementation of each rule.
 */

/** The arguments a question tool was called with, as the UI consumes them. */
export interface QuestionArgs {
	question?: string;
	details?: string;
	type?: "predict" | "check";
	multiSelect?: boolean;
	options?: QuestionOption[];
	explanation?: string;
	correctAnswer?: string;
	/** compress: what to compress, the accepted compression, and its pieces. */
	prompt?: string;
	reference?: string;
	mustInclude?: string[];
}

export interface QuestionEntry {
	kind: "question";
	id: string;
	toolCallId: string;
	toolName: string;
	args: QuestionArgs;
	/** null while unanswered — the record fact is the absent result. */
	answered: Verdict | null;

	options?: QuestionOption[];
	letters?: string[];
}

export type ViewEntry =
	| { kind: "user"; id: string; text: string }
	| { kind: "assistant"; id: string; text: string }
	| { kind: "plan"; id: string; mermaid: string }
	| QuestionEntry;

function textOf(m: LhMessage): string {
	const c = (m as { content?: unknown }).content;
	if (typeof c === "string") return c;
	if (!Array.isArray(c)) return "";
	return c
		.filter((p) => (p as { type?: string }).type === "text")
		.map((p) => String((p as { text?: string }).text ?? ""))
		.join("");
}

function callsOf(m: LhMessage): { id: string; name: string; arguments?: Record<string, unknown> }[] {
	const c = (m as { content?: unknown }).content;
	if (!Array.isArray(c)) return [];
	return c.filter((p) => (p as { type?: string }).type === "toolCall") as never;
}

/** Only a real verdict counts as an answer. An errored question call stores
 *  `{ error }` in details — treating that as a verdict renders an empty card
 *  and crashes anything that reads the answer's text. */
function verdictOf(details: unknown): Verdict | null {
	const value = details as { kind?: unknown } | null | undefined;
	if (!value) return null;
	if (value.kind !== "choice" && value.kind !== "free" && value.kind !== "open") return null;
	return value as Verdict;
}

function withOptions(
	toolName: string,
	toolCallId: string,
	args: QuestionArgs,
): Pick<QuestionEntry, "options" | "letters"> {
	const raw = (args.options ?? []) as QuestionOption[];
	if (!raw.length || toolName === "recall" || toolName === "explain") return {};
	const normalized = raw.map((option, index) => ({
		label: String(option?.label ?? ""),
		value: String(option?.value ?? "opt-" + index),
	}));
	// Graded questions shuffle so position is never a tell. An ask does NOT:
	// the doctrine tells the model to list a recommended option first, and
	// shuffling would destroy exactly that signal.
	if (toolName === "ask_user_question") return { options: normalized, letters: lettersFor(normalized.length) };
	const ordered = displayOrder(normalized, toolCallId);
	return { options: ordered, letters: lettersFor(ordered.length) };
}

export function projectSession(session: Session) {
	const results = resultsById(session.messages);
	const entries: ViewEntry[] = [];

	for (const m of session.messages) {
		const id = (m as LhMessage).id ?? "";
		if (m.role === "user") {
			const text = textOf(m);
			if (text.trim()) entries.push({ kind: "user", id, text });
			continue;
		}
		if (m.role !== "assistant") continue;

		const text = textOf(m);
		if (text.trim()) entries.push({ kind: "assistant", id, text });

		for (const call of callsOf(m)) {
			if (!call.id || !call.name) continue;
			if (call.name === "plan_init") {
				entries.push({ kind: "plan", id: call.id, mermaid: String(call.arguments?.mermaid ?? "") });
				continue;
			}
			if (!isQuestionTool(call.name)) continue;
			const args = (call.arguments ?? {}) as QuestionArgs;
			const result = results.get(call.id);
			const details = result ? verdictOf((result as { details?: unknown }).details) : null;
			entries.push({
				kind: "question",
				id: call.id,
				toolCallId: call.id,
				toolName: call.name,
				args,
				answered: (details as Verdict | null) ?? null,
				...withOptions(call.name, call.id, args),
			});
		}
	}

	const pending = pendingQuestion(session.messages);
	const pendingView = pending
		? {
				...pending,
				args: pending.args as QuestionArgs,
				...withOptions(pending.toolName, pending.toolCallId, pending.args as QuestionArgs),
			}
		: null;

	return {
		session: { id: session.id, goal: session.goal, createdAt: session.createdAt, updatedAt: session.updatedAt },
		phase: phaseOf(session),
		currentNodeId: currentNodeId(session.messages) ?? null,
		seenNodes: planNodesSeen(session.messages),
		plan: session.plan ?? null,
		entries,
		pending: pendingView,
	};
}
