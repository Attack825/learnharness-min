import type { AgentMessage } from "@earendil-works/pi-agent-core";

/** A record message: pi's native shape plus the app's one extra field.
 *  pi's session format gives entries ids, never messages; the client needs a
 *  per-message id for keys and for append-only adoption. Stripped before the
 *  provider ever sees it (see convertToLlm in agent.ts). */
export type LhMessage = AgentMessage & { id: string };

export interface QuestionOption {
	label: string;
	value: string;
}

/** A graded multiple-choice submission. */
export interface ChoiceAnswer {
	kind: "choice";
	/** Option VALUES (never labels, never display positions) — stable across shuffles. */
	values: string[];
	/** The display letters the learner actually saw, echoed back for the record only. */
	letters?: string[];
	dontKnow?: boolean;
	confidence?: number;
	thinking?: string;
	thinkingWhileReading?: string;
}

/** A free-recall submission — graded by the model on the following turn. */
export interface FreeAnswer {
	kind: "free";
	text: string;
	thinking?: string;
	thinkingWhileReading?: string;
}

export type Answer = ChoiceAnswer | FreeAnswer;

export interface PlanNode {
	id: string;
	title: string;
}

export interface PlanEdge {
	from: string;
	to: string;
}

export interface PlanTree {
	nodes: PlanNode[];
	edges: PlanEdge[];
	/** The mermaid block the teacher wrote, kept for display. */
	mermaid: string;
}

export type ChatInput =
	| { type: "text"; text: string }
	| { type: "answer"; toolCallId: string; answer: Answer }
;

/** One row of the conversation list. */
export interface SessionMeta {
	id: string;
	goal: string;
	createdAt: string;
	updatedAt: string;
	active: boolean;
}

export interface Session {
	id: string;
	goal: string;
	/** Absent = teaching. "drill" = the short-answer practice mode, which lives
	 *  OUTSIDE the plan: it never writes to the teaching record. */
	kind?: "drill";
	/** A drill's teaching conversation. */
	originChatId?: string;
	/** Snapshot of what the lesson has covered, taken when the drill was made:
	 *  the drill has its own record, so without this it would ask about anything. */
	drillContext?: string;
	/** THE record. This IS the agent state — replay is an assignment. */
	messages: LhMessage[];
	plan?: PlanTree;
	createdAt: string;
	updatedAt: string;
}

export type Phase = "probe" | "plan" | "teach";

export type QuestionToolName = "probe" | "recall" | "quiz" | "explain" | "short_answer" | "ask_user_question";

export interface PendingQuestion {
	toolCallId: string;
	toolName: QuestionToolName;
	messageId: string;
	/** The tool call's arguments exactly as the model wrote them. */
	args: Record<string, unknown>;
}

/** What a graded submission becomes, stored in the toolResult's details. */
export type Verdict =
	| {
			kind: "choice";
			dontKnow: boolean;
			values: string[];
			letters: string[];
			thinking?: string;
			thinkingWhileReading?: string;
			confidence?: number;
			correct: boolean;
			correctAnswer: string;
			explanation?: string;
	  }
	| {
			kind: "free";
			text: string;
			thinking?: string;
			thinkingWhileReading?: string;
			correctAnswer: string;
			/** A compression's load-bearing pieces, shown beside the reference. */
			mustInclude?: string[];
	  }
	| {
			/** ask_user_question — no right answer. */
			kind: "open";
			text: string;
	  };
