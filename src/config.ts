import { builtinModels, getBuiltinModels } from "@earendil-works/pi-ai/providers/all";
import type { Engine } from "./agent.ts";

/**
 * Model selection: one provider, one model, environment variables only. No
 * settings UI — this is a single-user local tool.
 *
 *   LH_PROVIDER=anthropic  LH_MODEL=claude-sonnet-4-5  ANTHROPIC_API_KEY=...
 *
 * Provider SDKs read their own API-key variables. A wrong model id fails
 * loudly with the ids that provider actually offers, rather than silently
 * picking another one — silently substituting a model would make every result
 * uninterpretable.
 */

export const PROVIDER = process.env.LH_PROVIDER ?? "anthropic";
export const MODEL_ID = process.env.LH_MODEL ?? "claude-sonnet-4-5";

let cached: Engine | undefined;

/** Test seam (the original's `headlessOverride` idiom): tests drive the real
 *  route handlers against a scripted provider instead of a network. */
export const engineOverride: { current?: Engine } = {};

export function engine(): Engine {
	if (engineOverride.current) return engineOverride.current;
	if (cached) return cached;
	const models = builtinModels();
	const model = models.getModel(PROVIDER, MODEL_ID);
	if (!model) {
		let available: string[] = [];
		try {
			available = (getBuiltinModels(PROVIDER as never) as { id?: string }[])
				.map((m) => m.id ?? "")
				.filter(Boolean);
		} catch {
			available = [];
		}
		throw new Error(
			"Unknown model: provider=" + PROVIDER + " model=" + MODEL_ID + ". " +
				(available.length
					? "Available ids for this provider: " + available.join(", ")
					: "Unknown provider — check LH_PROVIDER."),
		);
	}
	cached = { model, streamFn: models.streamSimple.bind(models) };
	return cached;
}
