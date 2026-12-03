import type { PlanEdge, PlanNode, PlanTree } from "./types.ts";

/**
 * The plan map: parse a mermaid "graph TD" block into a validated DAG.
 *
 * Doctrine (prompts/teacher/10-plan.md) says the map is a dependency graph,
 * not a syllabus: ids are permanent lowercase slugs because every later
 * quiz/explain call references one; "-->" means "from is required before to".
 *
 * Syntax subset — anything outside it is an ERROR, never silently ignored,
 * because a silently dropped line produces a map that disagrees with what the
 * teacher thinks it wrote:
 *
 *     graph TD
 *     a[Number primitives] --> b[Arithmetic operators] --> c[Expressions]
 *     b --> c          (labels optional; a repeated id keeps its last label)
 *     %% comments
 *
 * Deliberate differences from mermaid: no subgraphs, no styles/classes, no
 * quoted labels, no edge labels, no multiple edges on one line.
 */

export class PlanError extends Error {}

const HEADER = /^graph\s+(TD|TB|LR|RL|BT)\s*$/i;
const NODE = /^([A-Za-z0-9_-]+)\s*(?:\[([^\]]*)\])?$/;
const ID = /^[a-z0-9_-]+$/;

/** Parse + validate. Throws PlanError with a message written for the model to
 *  correct itself from (it flows back as the tool result). */
export function parsePlan(mermaid: string): PlanTree {
	const lines = mermaid.split(/\r?\n/);
	const nodes = new Map<string, string>();
	const edges: PlanEdge[] = [];
	const seenEdges = new Set<string>();
	let sawStatement = false;

	for (const raw of lines) {
		const line = raw.trim();
		if (!line) continue;
		if (line.startsWith("%%")) continue;
		if (HEADER.test(line)) continue;

		sawStatement = true;
		// A line with no arrow is a bare node declaration (mermaid allows it, and
		// re-labelling an existing id is a normal edit).
		const parts = line.split("-->");
		const parsed: string[] = [];
		for (const part of parts) {
			const m = NODE.exec(part.trim());
			if (!m) {
				throw new PlanError(
					"Unsupported node segment: \"" + part.trim() + "\" in line \"" + line +
						"\". Expected id or id[Title].",
				);
			}
			const id = m[1];
			if (!ID.test(id)) {
				throw new PlanError(
					"Bad node id \"" + id + "\": ids must be lowercase letters, digits, hyphens or " +
						"underscores, because every quiz and explain call references them as nodeId.",
				);
			}
			const label = m[2]?.trim();
			// Mermaid own rule: a repeated id keeps its last label.
			if (label) nodes.set(id, label);
			else if (!nodes.has(id)) nodes.set(id, id);
			parsed.push(id);
		}
		for (let i = 0; i < parsed.length - 1; i++) {
			const from = parsed[i];
			const to = parsed[i + 1];
			if (from === to) throw new PlanError("Self-loop on \"" + from + "\": a node cannot require itself.");
			const key = from + "\u0000" + to;
			if (seenEdges.has(key)) throw new PlanError("Duplicate edge: " + from + " --> " + to + ".");
			seenEdges.add(key);
			edges.push({ from, to });
		}
	}

	if (!sawStatement) throw new PlanError("The plan is empty. Write at least one id[Title] node.");
	if (nodes.size < 2) throw new PlanError("A plan needs at least two nodes — one landmark is not a map.");

	assertAcyclic(nodes, edges);

	return {
		nodes: [...nodes.entries()].map(([id, title]) => ({ id, title })),
		edges,
		mermaid,
	};
}

function assertAcyclic(nodes: Map<string, string>, edges: PlanEdge[]): void {
	const out = new Map<string, string[]>();
	for (const id of nodes.keys()) out.set(id, []);
	for (const { from, to } of edges) {
		if (!nodes.has(from)) throw new PlanError("Unknown node \"" + from + "\" in an edge.");
		if (!nodes.has(to)) throw new PlanError("Unknown node \"" + to + "\" in an edge.");
		out.get(from)!.push(to);
	}

	const WHITE = 0;
	const GREY = 1;
	const BLACK = 2;
	const color = new Map<string, number>();
	for (const id of nodes.keys()) color.set(id, WHITE);
	const stack: string[] = [];

	const visit = (id: string): void => {
		color.set(id, GREY);
		stack.push(id);
		for (const next of out.get(id)!) {
			const c = color.get(next);
			if (c === GREY) {
				const cycle = [...stack.slice(stack.indexOf(next)), next].join(" --> ");
				throw new PlanError("Cycle: " + cycle + ". Requires-edges must form a DAG.");
			}
			if (c === WHITE) visit(next);
		}
		stack.pop();
		color.set(id, BLACK);
	};

	for (const id of nodes.keys()) if (color.get(id) === WHITE) visit(id);
}

/** Node ids a question may tag with nodeId. */
export function planNodeIds(plan: PlanTree | undefined): string[] {
	return plan ? plan.nodes.map((n) => n.id) : [];
}
