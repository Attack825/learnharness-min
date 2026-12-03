/**
 * The client-facing projection of a session (see src/view.ts). Kept here as
 * plain data types so the client bundle never reaches into server modules.
 */

export type Phase = "probe" | "plan" | "teach";

export interface QuestionOption {
  label: string;
  value: string;
}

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
      mustInclude?: string[];
    }
  | { kind: "open"; text: string };

export interface QuestionEntry {
  kind: "question";
  id: string;
  toolCallId: string;
  toolName: string;
  args: {
    question?: string;
    details?: string;
    type?: "predict" | "check";
    multiSelect?: boolean;
    options?: QuestionOption[];
    explanation?: string;
    correctAnswer?: string;
    prompt?: string;
    reference?: string;
    mustInclude?: string[];
  };
  answered: Verdict | null;
  options?: QuestionOption[];
  letters?: string[];
}

export type Entry =
  | { kind: "user"; id: string; text: string }
  | { kind: "assistant"; id: string; text: string }
  | { kind: "plan"; id: string; mermaid: string }
  | QuestionEntry;

export interface PlanNode {
  id: string;
  title: string;
}

export interface View {
  session: { id: string; goal: string; createdAt: string; updatedAt: string };
  phase: Phase;
  currentNodeId: string | null;
  seenNodes: string[];
  plan: { nodes: PlanNode[]; edges: { from: string; to: string }[]; mermaid: string } | null;
  entries: Entry[];
  /** The one unanswered question, if any (a projection, not a record field). */
  pending: {
    toolCallId: string;
    toolName: string;
    messageId: string;
    args: QuestionEntry["args"];
    options?: QuestionOption[];
    letters?: string[];
  } | null;
}

export interface SessionRow {
  id: string;
  goal: string;
  createdAt: string;
  updatedAt: string;
  phase: Phase;
  waiting: boolean;
  active: boolean;
}
