import fs from "node:fs";
import path from "node:path";
import { Agent } from "@earendil-works/pi-agent-core";
import type { AgentMessage, AgentTool } from "@earendil-works/pi-agent-core";
import type { Message, Model } from "@earendil-works/pi-ai";
import type { Session } from "./types.ts";
import { hasProbeDone } from "./derive.ts";
import { proberTools, teacherTools, type ToolContext } from "./tools.ts";

export type AgentKind = "prober" | "teacher";

/** The model + stream function a turn runs on. Injected, so tests drive a
 *  scripted provider and production drives a real one (see config.ts). */
export interface Engine {
	model: Model<any>;
	streamFn: any;
}

const ROOT = process.env.LH_ROOT ?? process.cwd();
const PROMPTS = path.join(ROOT, "src", "prompts");

function fragments(dir: string): string[] {
	if (!fs.existsSync(dir)) return [];
	return fs
		.readdirSync(dir)
		.filter((f) => /^\d+-[\w.-]+\.md$/.test(f))
		.sort()
		.map((f) => fs.readFileSync(path.join(dir, f), "utf8").trim())
		.filter(Boolean);
}

/** Composition order (same as the original): the base prompt, the phase
 *  fragments, then the shared appendix. Joined with a separator so segments
 *  stay visually distinct to the model. */
function compose(phaseDir: string): string {
	const base = fs.readFileSync(path.join(PROMPTS, "00-system.md"), "utf8").trim();
	return [base, ...fragments(path.join(PROMPTS, phaseDir)), ...fragments(path.join(PROMPTS, "shared"))].join("\n\n---\n\n");
}

const SYSTEM_PROMPT: Record<AgentKind, string> = {
	prober: compose("prober"),
	teacher: compose("teacher"),
};

/** pi messages carry no id; ours do. The provider must never see it. */
function stripIds(messages: AgentMessage[]): Message[] {
	return messages.map((m) => {
		const { id, ...rest } = m as AgentMessage & { id?: string };
		void id;
		return rest as unknown as Message;
	});
}

/**
 * Construct the agent for this session RIGHT NOW. Phase is not a stored
 * field: it is read off the record, and the record decides which agent gets
 * built. That is the whole probe-to-teacher handoff — no separate service, no
 * migration of state, the same transcript read by a different reader.
 *
 * Building fresh every turn is also what keeps the current phase doctrine in
 * force: an agent constructed during probing keeps the prober prompt forever.
 */
export function buildAgent(
	session: Session,
	engine: Engine,
): { agent: Agent; kind: AgentKind; tools: Record<string, AgentTool<any>> } {
	const kind: AgentKind = hasProbeDone(session.messages) ? "teacher" : "prober";
	const ctx: ToolContext = {
		session,
		setPlan(plan) {
			session.plan = plan;
		},
	};
	const tools = kind === "teacher" ? teacherTools(ctx) : proberTools(ctx);
	const agent = new Agent({
		initialState: {
			systemPrompt: SYSTEM_PROMPT[kind],
			model: engine.model,
			// pi takes an array; the registry is a name-keyed record.
			tools: Object.values(tools),
			messages: [...session.messages] as AgentMessage[],
		},
		streamFn: engine.streamFn,
		convertToLlm: stripIds,
		// LH_API_KEY works for every provider. Unset means the provider reads its
		// own variable (ANTHROPIC_API_KEY, OPENAI_API_KEY, ...), which is the
		// default and the only thing most people need.
		getApiKey: () => process.env.LH_API_KEY || undefined,
	});
	return { agent, kind, tools };
}