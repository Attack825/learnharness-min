import { Type } from "typebox";
import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import type { PlanTree, QuestionOption, Session } from "./types.ts";
import { parsePlan, planNodeIds, PlanError } from "./plan.ts";
import { hasProbeDone, pendingQuestion } from "./derive.ts";
import { fileTools } from "./file-tools.ts";

/**
 * The tool set. Two things here are load-bearing, everything else is glue:
 *
 *  1. A question tool returns a TERMINATING placeholder. pi ends the run when
 *     every result in the batch terminates, so a posed question IS the end of
 *     the turn. The placeholder is never persisted (details === null is the
 *     marker); the record ends at the unanswered call, and the learner answer
 *     arrives next turn as this call real result.
 *  2. An invalid argument comes back as an ERROR RESULT, not an exception:
 *     the message is written for the model to correct itself from. This is how
 *     nodeId discipline survives without any server-side enforcement.
 */

export interface ToolContext {
	session: Session;
	setPlan(plan: PlanTree): void;
}

export function questionResult(): AgentToolResult<null> {
	return {
		content: [{ type: "text", text: "Question posed — the turn ends here; the learner graded answer arrives as this call result." }],
		details: null,
		terminate: true,
	};
}

function errorResult(text: string): AgentToolResult<Record<string, unknown>> {
	return { content: [{ type: "text", text }], details: { error: text }, isError: true };
}

function ackResult(text: string, details: Record<string, unknown>, terminate = false): AgentToolResult<Record<string, unknown>> {
	return { content: [{ type: "text", text }], details, ...(terminate ? { terminate: true } : {}) };
}

/** Some models emit `options` as a JSON-encoded string instead of an array.
 *  pi runs this BEFORE schema validation, so the call lands instead of coming
 *  back as a validation error and burning a retry turn. Anything unparseable
 *  passes through untouched — validation then reports honestly. */
function parseOptionsIfString(options: unknown): unknown {
	if (typeof options !== "string") return options;
	try {
		const parsed: unknown = JSON.parse(options);
		if (Array.isArray(parsed)) return parsed;
	} catch {
		/* not JSON — fall through untouched */
	}
	return options;
}

function prepareQuestionArguments<T extends object>(args: unknown): T {
	if (args && typeof args === "object" && !Array.isArray(args)) {
		const o = args as { options?: unknown };
		if (typeof o.options === "string") {
			const parsed = parseOptionsIfString(o.options);
			if (parsed !== o.options) return { ...o, options: parsed } as T;
		}
		return o as T;
	}
	return args as T;
}

const optionLetterNote =
	"When single-select options are lettered, each selected answer includes its displayed `letter`.";

const optionSchema = Type.Array(
	Type.Object({
		label: Type.String({ description: "The option as the learner reads it. A bare claim — no reasoning, no why." }),
		value: Type.String({ description: "A short stable id for this option (a, b, c, or a slug). Grading matches on value." }),
	}),
	{ minItems: 2, description: "At least two options. Each WRONG option is the answer a learner holding one specific wrong model would give." },
);

function quizDescription(name: string, tagged: boolean): string {
	const base =
		"Ask the learner a GRADED question with a known correct answer, then instantly grade and give feedback. " +
		"Unlike ask_user_question (which collects preferences/decisions with no right answer), " +
		name +
		" always has a correct answer supplied by you, marks the learner selection right or wrong, reveals the " +
		"correct answer, and shows your explanation. Options only, single select, plus an automatic I-do-not-know " +
		"choice so the learner can signal a genuine gap instead of guessing. An always-present optional thinking " +
		"field lets the learner attach his reasoning to ANY answer; it reaches you only when non-empty. " +
		"No free-text answers — for non-graded questions use ask_user_question instead. " +
		optionLetterNote;
	const taggedPart = tagged
		? " Every call declares type (the question role: predict before you teach the step, check after) and nodeId " +
			"(the plan node this question is about — validated against the plan map at call time; an unknown id comes back as an error)."
		: "";
	return base + taggedPart;
}

/** The prober multiple-choice tool. Named probe, not quiz: the probe and teach
 *  schemas differ (no type, no nodeId while probing), and a shared name lets
 *  the model carry its probe-phase call shape into teaching. */
export function probeTool(): AgentTool<any> {
	return {
		name: "probe",
		label: "probe",
		prepareArguments: prepareQuestionArguments,
		description: quizDescription("probe", false),
		parameters: Type.Object({
			question: Type.String({ description: "The question. Markdown and LaTeX render; use $...$ for inline math." }),
			options: optionSchema,
			correctAnswer: Type.String({ description: "The VALUE of the correct option. Commit it before you see any answer." }),
			explanation: Type.String({ description: "Why the correct option is correct — written BEFORE correctAnswer, so the reasoning is committed first. Revealed only after the learner answers." }),
		}),
		executionMode: "sequential",
		execute: async () => questionResult(),
	};
}

/** Free recall while probing: no options, the learner commits words. */
export function recallTool(): AgentTool<any> {
	return {
		name: "recall",
		label: "recall",
		prepareArguments: prepareQuestionArguments,
		description:
			"Ask the learner to EXPLAIN something in his own words — a graded check with NO options: he types a free-text answer. " +
			"THE COMMITMENT RULE: correctAnswer is the FULL correct answer in your own words, reasoning included, " +
			"COMMITTED before he ever sees the question. When his answer returns, grade it strictly against the commitment — " +
			"never revise it after seeing his words. He sees the committed answer on submit.",
		parameters: Type.Object({
			question: Type.String({ description: "The question. Markdown and LaTeX render." }),
			correctAnswer: Type.String({ description: "The full correct answer, with its reasoning, committed in advance." }),
		}),
		executionMode: "sequential",
		execute: async () => questionResult(),
	};
}

/** Option sanity shared by ask (and mirrored by quiz): labels non-empty,
 *  resolved values (trimmed `value`, falling back to the trimmed label)
 *  distinct. The invalid call never reaches the learner — the problems come
 *  back as a tool error and the model retries. */
export function askOptionProblems(options: Array<{ label?: unknown; value?: unknown }>): string[] {
	const problems: string[] = [];
	const keys: string[] = [];
	options.forEach((option, i) => {
		const label = String(option?.label ?? "").trim();
		if (!label) {
			problems.push("options[" + i + "].label is empty — every option needs a label.");
			return;
		}
		const key = String(option?.value ?? "").trim() || label;
		if (keys.includes(key)) problems.push('Two options resolve to the same value "' + key + '" — options must be distinct.');
		keys.push(key);
	});
	return problems;
}

export function askUserQuestionTool(): AgentTool<any> {
	return {
		name: "ask_user_question",
		label: "ask_user_question",
		prepareArguments: prepareQuestionArguments,
		description:
			"Ask the learner a single question. NOT graded — there is no correct answer. Use when requirements are ambiguous, " +
			"preferences are needed, a decision would materially affect the lesson, or you need an open-ended response. " +
			optionLetterNote,
		parameters: Type.Object({
			question: Type.String({
				description: "The single question to ask the learner.",
			}),
			details: Type.Optional(
				Type.String({ description: "Optional extra context or instructions shown under the question." }),
			),
			options: Type.Optional(
				Type.Array(Type.Object({ label: Type.String(), value: Type.Optional(Type.String()) }), {
					minItems: 2,
					description:
						"Optional multiple-choice options. Omit for free-form text input. " +
						"The learner can always choose 'Other' and type a custom answer when options are provided.",
				}),
			),
			multiSelect: Type.Optional(
				Type.Boolean({ description: "Set to true to allow multiple answers to the same question." }),
			),
		}),
		executionMode: "sequential",
		execute: async (_id, input: any) => {
			const problems = askOptionProblems(input?.options ?? []);
			if (problems.length > 0) return errorResult(problems.join(" "));
			return questionResult();
		},
	};
}

/** The probe to planning seam. Not terminating: after it succeeds the prober
 *  says one closing sentence, then the server starts the teacher own turn. */
export function probeDoneTool(ctx: ToolContext): AgentTool<any> {
	return {
		name: "probe_done",
		label: "probe_done",
		description:
			"Conclude the probing phase and hand off to the teaching phase. Call this ONCE, when the learner goal is clear and " +
			"the evidence about their understanding is sufficient to choose a starting point and plan a path. A topic request " +
			"alone is not that evidence. The input IS the learner assessment: for the strands the lesson depends on, report what " +
			"the learner can reason from, how they connect the ideas, where their reasoning ran out, and what still needs " +
			"checking. Report bounds supported by the evidence; do not force a miss once the learner has demonstrated what the " +
			"lesson needs. The assessment streams to the learner live and becomes the handoff artifact the teacher plans from. " +
			"Refused while a question is still open, and after the probe is already concluded. The call ENDS your turn, so write " +
			"your closing sentence BEFORE it, in the same reply.",
		parameters: Type.Object({
			assessment: Type.Object({
				strands: Type.Array(
					Type.Object({
						strand: Type.String({ description: "The dependency strand (e.g. the derivative as a limit) — a name the plan can hang a node on." }),
						assessment: Type.String({ description: "What the learner reliably reasons from (the floor) and where their reasoning runs out (the ceiling), as supported by the evidence. Include misconceptions and distinguish untested bounds from observed gaps." }),
					}),
					{ minItems: 1 },
				),
				summary: Type.Optional(Type.String({ description: "Optional synthesis: the learner goal and where teaching should start." })),
			}),
		}),
		execute: async (_id, input: any) => {
			if (hasProbeDone(ctx.session.messages)) {
				return errorResult("The probe is already concluded — probe_done fires exactly once.");
			}
			const pending = pendingQuestion(ctx.session.messages);
			if (pending) {
				return errorResult("A question is still open — resolve it before concluding the probe. probe_done only fires with no question outstanding.");
			}
			const strands: { strand: string; assessment: string }[] = input?.assessment?.strands ?? [];
			return ackResult(
				"Assessment recorded. The probe is concluded; the teacher takes over on the next turn.",
				{ ok: true, strands: strands.length, summary: input?.assessment?.summary ?? null },
				true,
			);
		},
	};
}

export function planInitTool(ctx: ToolContext): AgentTool<any> {
	return {
		name: "plan_init",
		label: "plan_init",
		description:
			"Write or REWRITE this session plan map — the dependency graph the learner sees. Call it once right after the probe " +
			"concludes, to present the map; re-call it whenever the map is wrong. The new block replaces the tree wholesale. " +
			"Calling it ENDS your turn (the learner confirms the plan before teaching begins), so write the approach in prose " +
			"BEFORE this call. Node ids are permanent: every later quiz and explain call references one as nodeId, and an " +
			"unknown id comes back as an error.",
		parameters: Type.Object({
			mermaid: Type.String({
				minLength: 1,
				description:
					"A mermaid graph block, e.g.:\ngraph TD\n  primitives[Number primitives] --> operators[Arithmetic operators] --> expressions[Evaluating expressions]\n" +
					"The only strict rule: ids are permanent lowercase slugs (a-z, 0-9, hyphens/underscores) — checks reference them via nodeId. " +
					"Titles are free single-line text, but a title containing punctuation or math must be quoted (b[\"u = x^3\"]); " +
					"--> means from = prerequisite (chains fine); no subgraphs, styles, or classes.",
			}),
		}),
		execute: async (_id, input: any) => {
			try {
				const tree = parsePlan(String(input?.mermaid ?? ""));
				ctx.setPlan(tree);
				return ackResult(
					"Plan recorded: " + tree.nodes.length + " nodes. Ask the learner to confirm this plan before teaching anything — " +
						"this call ended your turn, so the confirmation is his next move. These are the plan node ids — the only valid " +
						"nodeId values for every quiz and explain call from here on: " + tree.nodes.map((n) => n.id).join(", "),
					{ ok: true, nodes: tree.nodes.map((n) => n.id) },
					true,
				);
			} catch (err) {
				if (err instanceof PlanError) return errorResult(err.message);
				throw err;
			}
		},
	};
}

function nodeGate(ctx: ToolContext, nodeId: unknown): string | undefined {
	const ids = planNodeIds(ctx.session.plan);
	if (!ids.length) return "No plan exists yet — call plan_init first (it is what creates the node ids).";
	if (typeof nodeId !== "string" || !ids.includes(nodeId)) {
		return "Unknown nodeId " + JSON.stringify(nodeId ?? null) + ". Valid nodeId values: " + ids.join(", ") + ".";
	}
	return undefined;
}

export function quizTool(ctx: ToolContext): AgentTool<any> {
	return {
		name: "quiz",
		label: "quiz",
		prepareArguments: prepareQuestionArguments,
		description: quizDescription("quiz", true),
		parameters: Type.Object({
			type: Type.Union([Type.Literal("predict"), Type.Literal("check")], {
				description: "predict = posed BEFORE the step is taught, to motivate it and gate it. check = posed AFTER the step is taught, to verify it landed.",
			}),
			nodeId: Type.String({ description: "The plan node this question is about — an exact id from this session plan_init." }),
			question: Type.String({ description: "The question. Markdown and LaTeX render." }),
			options: optionSchema,
			correctAnswer: Type.String({ description: "The VALUE of the correct option." }),
			explanation: Type.String({ description: "Why the correct option is correct — committed before correctAnswer." }),
		}),
		executionMode: "sequential",
		execute: async (_id, input: any) => {
			const bad = nodeGate(ctx, input?.nodeId);
			if (bad) return errorResult(bad);
			return questionResult();
		},
	};
}

export function explainTool(ctx: ToolContext): AgentTool<any> {
	return {
		name: "explain",
		label: "explain",
		prepareArguments: prepareQuestionArguments,
		description:
			"Ask the learner to EXPLAIN something in his own words — a graded check with NO options: he types a free-text answer. " +
			"THE COMMITMENT RULE: correctAnswer is the FULL correct answer in your own words, reasoning included, COMMITTED " +
			"before he ever sees the question. When his answer returns, grade it strictly against the commitment — never revise it " +
			"after seeing his words. He sees the committed answer on submit. Every call declares type (predict or check) and " +
			"nodeId (the plan node it is about; an unknown id comes back as an error).",
		parameters: Type.Object({
			type: Type.Union([Type.Literal("predict"), Type.Literal("check")], {
				description: "predict = posed BEFORE the step is taught. check = posed AFTER it is taught.",
			}),
			nodeId: Type.String({ description: "The plan node this question is about." }),
			question: Type.String({ description: "The question." }),
			correctAnswer: Type.String({ description: "The full correct answer with its reasoning, committed in advance." }),
		}),
		executionMode: "sequential",
		execute: async (_id, input: any) => {
			const bad = nodeGate(ctx, input?.nodeId);
			if (bad) return errorResult(bad);
			return questionResult();
		},
	};
}

/**
 * The quizzing mechanic: MULTIPLE CHOICE or FREE RECALL, never both.
 *
 * The original exposes this as a setting ("explain: true arms free-recall and
 * drops the MC quiz"). Registering both at once looks harmless and is not:
 * the model mixes formats question to question, so the learner cannot settle
 * into one way of answering, and a probe that switches format mid-stride
 * measures two different things. One tool at a time is the contract.
 */
export function quizMechanic(): "choice" | "free" {
	return process.env.LH_MECHANIC === "free" ? "free" : "choice";
}

/**
 * Close a SECTION, not a step.
 *
 * The checks verify that one reasoning step landed. A compression asks for the
 * whole stretch back in one or two sentences — the learner's own abstraction,
 * not the lesson's wording. That is the only question that shows whether the
 * pieces are connected or merely present.
 *
 * Graded by MEANING: `reference` and `mustInclude` are committed before the
 * answer, so "the idea is in there" cannot be retrofitted onto nonsense — but a
 * different phrasing carrying the same structure is correct.
 */
export function compressTool(ctx: ToolContext): AgentTool<any> {
	return {
		name: "compress",
		label: "compress",
		description:
			"Have the learner COMPRESS what he has covered: one or two sentences, in his own words, that carry the whole " +
			"stretch. This is NOT a detail check — the checks already did that — and NOT a summary of your words: he is " +
			"building his own abstraction. Pose it ONLY when the learner asks for a self-test (the 〔压缩自测〕 message); " +
			"never at a fixed point of your own choosing. After the verdict you return to the plan unchanged. " +
			"Write `reference` (the compression you would accept) and `mustInclude` (the load-bearing pieces) BEFORE asking. " +
			"When his answer returns, grade against them by MEANING: a different phrasing that keeps the structure is correct; " +
			"a phrase-matching answer that drops a piece is not. The card shows him the reference and the pieces after he submits.",
		parameters: Type.Object({
			nodeId: Type.String({ description: "The plan node this section closes — an exact id from this session's plan_init." }),
			prompt: Type.String({
				description: "What to compress, as one question. e.g. 用一两句话，把从欧拉乘积到「零点在临界线」这条路压出来。",
			}),
			reference: Type.String({
				description: "The compression you would accept, in your own words, committed before you see his answer.",
			}),
			mustInclude: Type.Array(Type.String(), {
				minItems: 1,
				maxItems: 5,
				description: "The load-bearing pieces a correct compression must contain — the checklist you will grade against.",
			}),
		}),
		executionMode: "sequential",
		execute: async (_id, input: any) => {
			const bad = nodeGate(ctx, input?.nodeId);
			if (bad) return errorResult(bad);
			return questionResult();
		},
	};
}

/** The prober set. probe_done is ALWAYS present — it is how the phase ends,
 *  and a prober that can never conclude is a lockout. */
export function proberTools(ctx: ToolContext): Record<string, AgentTool<any>> {
	const quizzing: Record<string, AgentTool<any>> =
		quizMechanic() === "free" ? { recall: recallTool() } : { probe: probeTool() };
	return {
		...quizzing,
		ask_user_question: askUserQuestionTool(),
		probe_done: probeDoneTool(ctx),
		// The prober inspects the learner's files while assessing the edge.
		...fileTools(),
	};
}

/** The teacher set. plan_init is always there; quizzing follows the mechanic. */
export function teacherTools(ctx: ToolContext): Record<string, AgentTool<any>> {
	const quizzing: Record<string, AgentTool<any>> =
		quizMechanic() === "free" ? { explain: explainTool(ctx) } : { quiz: quizTool(ctx) };
	return {
		plan_init: planInitTool(ctx),
		...quizzing,
		// Compression is its own mechanic: it must exist under BOTH quizzing
		// settings, or the one question that tests synthesis would vanish
		// whenever the learner picked multiple choice.
		compress: compressTool(ctx),
		ask_user_question: askUserQuestionTool(),
		...fileTools(),
	};
}
