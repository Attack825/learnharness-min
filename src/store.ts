import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { LhMessage, Session, SessionMeta } from "./types.ts";

/**
 * Persistence: one JSON file per conversation, plus one pointer file that
 * names the active one.
 *
 *   data/sessions/<id>.json    the record (this IS the agent state)
 *   data/sessions/active.json  { id } — which conversation the page shows
 *
 * A conversation is a first-class object rather than a single slot: the learner
 * starts several over time and switches back to an unfinished one. The list is
 * derived from the directory, so deleting a file is deleting a conversation —
 * no index to keep in sync.
 *
 * Writes are atomic (temp file + rename): a crash mid-write must never leave a
 * half-written record, because a half-written record is a corrupted agent state.
 */

// The project root, not this module's URL: the bundler rewrites module
// locations, and Next always runs with the app root as cwd.
const ROOT = process.env.LH_ROOT ?? process.cwd();

export const DATA_DIR = process.env.LH_DATA_DIR
	? path.resolve(process.env.LH_DATA_DIR)
	: path.join(ROOT, "data", "sessions");

const ACTIVE = () => path.join(DATA_DIR, "active.json");
const sessionPath = (id: string) => path.join(DATA_DIR, id + ".json");
const SAFE_ID = /^[A-Za-z0-9_-]+$/;

export function newMessageId(): string {
	return "msg_" + randomUUID().replace(/-/g, "").slice(0, 16);
}

function ensureDir(): void {
	fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readSessionFile(file: string): Session | undefined {
	try {
		const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Session;
		if (!parsed || typeof parsed.id !== "string" || !Array.isArray(parsed.messages)) return undefined;
		return parsed;
	} catch {
		return undefined;
	}
}

/** The old single-slot file becomes the first conversation, not a lost one. */
function migrateLegacy(): void {
	const legacy = path.join(DATA_DIR, "current.json");
	if (!fs.existsSync(legacy)) return;
	const session = readSessionFile(legacy);
	if (!session || !SAFE_ID.test(session.id)) {
		fs.renameSync(legacy, legacy + ".broken");
		return;
	}
	const target = sessionPath(session.id);
	if (!fs.existsSync(target)) fs.renameSync(legacy, target);
	else fs.unlinkSync(legacy);
	if (!activeId()) setActive(session.id);
}

export function saveSession(session: Session): void {
	ensureDir();
	session.updatedAt = new Date().toISOString();
	const target = sessionPath(session.id);
	const tmp = target + ".tmp";
	fs.writeFileSync(tmp, JSON.stringify(session, null, 2));
	fs.renameSync(tmp, target);
}

export function loadSession(id: string): Session | undefined {
	if (!SAFE_ID.test(id)) return undefined;
	return readSessionFile(sessionPath(id));
}

/** Newest first. Reading every file is fine at this scale and keeps the
 *  directory the only index. */
export function listSessions(): Session[] {
	ensureDir();
	migrateLegacy();
	const out: Session[] = [];
	for (const name of fs.readdirSync(DATA_DIR)) {
		if (!name.endsWith(".json") || name === "active.json") continue;
		const session = readSessionFile(path.join(DATA_DIR, name));
		if (session) out.push(session);
	}
	return out.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

export function activeId(): string | undefined {
	try {
		const parsed = JSON.parse(fs.readFileSync(ACTIVE(), "utf8")) as { id?: unknown };
		return typeof parsed.id === "string" && SAFE_ID.test(parsed.id) ? parsed.id : undefined;
	} catch {
		return undefined;
	}
}

export function setActive(id: string): void {
	ensureDir();
	fs.writeFileSync(ACTIVE(), JSON.stringify({ id }, null, 2));
}

export function loadActive(): Session | undefined {
	migrateLegacy();
	const id = activeId();
	if (id) {
		const session = loadSession(id);
		if (session) return session;
	}
	// The pointer can outlive its file (a delete, a manual rm). Fall back to the
	// newest conversation instead of pretending nothing exists.
	const first = listSessions()[0];
	if (!first) return undefined;
	setActive(first.id);
	return first;
}

export function createSession(goal: string): Session {
	ensureDir();
	const now = new Date().toISOString();
	const session: Session = {
		id: randomUUID(),
		goal: goal.trim(),
		messages: [],
		createdAt: now,
		updatedAt: now,
	};
	saveSession(session);
	setActive(session.id);
	return session;
}

export function deleteSession(id: string): boolean {
	if (!SAFE_ID.test(id)) return false;
	const target = sessionPath(id);
	if (!fs.existsSync(target)) return false;
	fs.unlinkSync(target);
	if (activeId() === id) {
		const next = listSessions()[0];
		if (next) setActive(next.id);
		else fs.rmSync(ACTIVE(), { force: true });
	}
	return true;
}

/** Light list row: enough to choose a conversation, not the whole transcript. */
export function metaOf(session: Session, active: boolean): SessionMeta {
	return {
		id: session.id,
		goal: session.goal,
		createdAt: session.createdAt,
		updatedAt: session.updatedAt,
		active,
	};
}

/** Mint ids at the single canonical write (pi messages carry none). */
export function stamp(message: LhMessage): LhMessage {
	return message.id ? message : ({ ...message, id: newMessageId() } as LhMessage);
}