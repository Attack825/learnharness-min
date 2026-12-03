import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { Type } from "typebox";
import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";

/**
 * Read-only access to the learner's own files — the reason "teach me this
 * project's code" is possible at all.
 *
 * Safety posture (the original's, and the only defensible one here):
 *
 *  - READ-ONLY by construction. No shell, no writes, no renames. There is no
 *    tool in this file that can change a byte.
 *  - The agent reads what the learner points at; nothing is auto-injected.
 *  - A sensitive-path guard refuses the places where credentials live
 *    (.ssh, .aws, .env, key material, the app's auth store). This is
 *    path-based defense in depth, NOT a sandbox: whatever a tool reads is sent
 *    to the model provider.
 *  - Every result is bounded (50 KB / 2000 lines / 200 matches), because a
 *    tool that can dump a 200 MB file into the context is a tool that can end
 *    the lesson.
 */

const HOME = os.homedir();
const MAX_BYTES = 50 * 1024;
const MAX_LINES = 2000;
const MAX_ENTRIES = 300;
const MAX_MATCHES = 200;
const MAX_LINE_CHARS = 500;
const MAX_FILE_BYTES = 1024 * 1024;
const WALK_TIMEOUT_MS = 8000;

/** Directories never entered while walking: noise, not knowledge. */
const SKIP_DIRS = new Set([
  "node_modules", ".git", ".next", "dist", "build", "target", "vendor",
  "__pycache__", ".venv", "venv", ".idea", ".gradle", "coverage", ".turbo",
]);

/** Refused outright, wherever they appear. */
const SENSITIVE_DIRS = new Set([".ssh", ".aws", ".gnupg", ".kube", ".docker"]);
const SENSITIVE_NAMES = new Set(["id_rsa", "id_ed25519", "auth.json", ".npmrc", ".netrc", "chatgpt-credentials.json", "credentials.json"]);

function refusal(abs: string): string | undefined {
  const segments = abs.split(path.sep).map((part) => part.toLowerCase());
  for (const part of segments) {
    if (SENSITIVE_DIRS.has(part)) return 'Refused: "' + abs + '" is in a protected location (' + part + "). Credentials are never read.";
  }
  const name = path.basename(abs).toLowerCase();
  if (name.startsWith(".env")) return 'Refused: "' + abs + '" looks like an environment file. Credentials are never read.';
  if (SENSITIVE_NAMES.has(name)) return 'Refused: "' + abs + '" looks like a credential store.';
  return undefined;
}

/** Absolute paths pass through; `~` and relative paths resolve against the
 *  learner's home — the harness has no meaningful cwd, and "find my notes"
 *  should just work. */
export function resolveLearnerPath(input: string): string {
  const raw = input.trim();
  if (raw === "~") return HOME;
  if (raw.startsWith("~/") || raw.startsWith("~\\")) return path.join(HOME, raw.slice(2));
  return path.isAbsolute(raw) ? path.normalize(raw) : path.resolve(HOME, raw);
}

function errorResult(text: string): AgentToolResult<Record<string, unknown>> {
  return { content: [{ type: "text", text }], details: { error: text }, isError: true };
}

function textResult(text: string, details: Record<string, unknown> = {}): AgentToolResult<Record<string, unknown>> {
  return { content: [{ type: "text", text }], details };
}

function bytesOf(text: string): number {
  return Buffer.byteLength(text, "utf8");
}

/** Cut to the byte budget on a line boundary and say how to continue. */
function clip(body: string, pathForHint: string, firstLine: number): string {
  if (bytesOf(body) <= MAX_BYTES) return body;
  const lines = body.split("\n");
  const kept: string[] = [];
  let size = 0;
  for (const line of lines) {
    const next = size + bytesOf(line) + 1;
    if (next > MAX_BYTES) break;
    kept.push(line);
    size = next;
  }
  return (
    kept.join("\n") +
    "\n\n[truncated at 50 KB — continue with " + pathForHint + " offset=" + (firstLine + kept.length) + "]"
  );
}

async function looksBinary(file: string): Promise<boolean> {
  const handle = await fs.open(file, "r");
  try {
    const buffer = Buffer.alloc(1024);
    const { bytesRead } = await handle.read(buffer, 0, 1024, 0);
    return buffer.subarray(0, bytesRead).includes(0);
  } finally {
    await handle.close();
  }
}

export function fileTools(): Record<string, AgentTool<any>> {
  return {
    read: {
      name: "read",
      label: "read",
      description:
        "Read a UTF-8 text file from the learner's machine. Offset/limit slice by line (1-indexed). " +
        "Results are capped at 2000 lines / 50 KB and tell you how to continue. " +
        "Binary files and credential stores are refused. Read-only: this tool cannot modify anything.",
      parameters: Type.Object({
        path: Type.String({ minLength: 1, description: "Absolute path, or relative to the learner's home directory" }),
        offset: Type.Optional(Type.Integer({ minimum: 1, description: "First line to return (1-indexed)" })),
        limit: Type.Optional(Type.Integer({ minimum: 1, description: "How many lines to return" })),
      }),
      executionMode: "sequential",
      execute: async (_id, input: any) => {
        const target = resolveLearnerPath(String(input?.path ?? ""));
        const denied = refusal(target);
        if (denied) return errorResult(denied);
        try {
          const stat = await fs.stat(target);
          if (stat.isDirectory()) return errorResult('"' + target + '" is a directory — use ls.');
          if (stat.size > MAX_FILE_BYTES) return errorResult('"' + target + '" is ' + Math.round(stat.size / 1024) + " KB; that is too large to read whole. Use grep to find the part you need.");
          if (await looksBinary(target)) return errorResult('"' + target + '" looks binary (contains NUL bytes).');
          const text = await fs.readFile(target, "utf8");
          const all = text.split("\n");
          const first = Math.max(1, Number(input?.offset ?? 1));
          const limit = Math.min(MAX_LINES, Number(input?.limit ?? MAX_LINES));
          const slice = all.slice(first - 1, first - 1 + limit);
          if (slice.length === 0) return textResult("[no lines in that range — the file has " + all.length + "]");
          const body = clip(slice.join("\n"), input?.path ?? target, first);
          const range = "lines " + first + "-" + (first + slice.length - 1) + " of " + all.length;
          return textResult("[" + target + " · " + range + "]\n\n" + body, { path: target, lines: all.length });
        } catch (err) {
          return errorResult('Cannot read "' + target + '": ' + (err instanceof Error ? err.message : String(err)));
        }
      },
    },

    ls: {
      name: "ls",
      label: "ls",
      description: "List a directory on the learner's machine (names, kind, size). Capped at 300 entries. Read-only.",
      parameters: Type.Object({
        path: Type.String({ minLength: 1, description: "Absolute path, or relative to the learner's home directory" }),
      }),
      executionMode: "sequential",
      execute: async (_id, input: any) => {
        const target = resolveLearnerPath(String(input?.path ?? ""));
        const denied = refusal(target);
        if (denied) return errorResult(denied);
        try {
          const entries = await fs.readdir(target, { withFileTypes: true });
          const rows = entries
            .filter((entry) => !entry.name.startsWith(".") || entry.name === ".env.example")
            .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
            .slice(0, MAX_ENTRIES)
            .map((entry) => (entry.isDirectory() ? entry.name + "/" : entry.name));
          const more = entries.length > MAX_ENTRIES ? "\n[" + (entries.length - MAX_ENTRIES) + " more entries not shown]" : "";
          return textResult("[" + target + "]\n" + rows.join("\n") + more, { path: target, count: entries.length });
        } catch (err) {
          return errorResult('Cannot list "' + target + '": ' + (err instanceof Error ? err.message : String(err)));
        }
      },
    },

    grep: {
      name: "grep",
      label: "grep",
      description:
        "Search file CONTENTS under a directory with a JavaScript regular expression. Skips node_modules/.git/build noise, " +
        "binary files and anything over 1 MB. Returns up to 200 matching lines. Read-only.",
      parameters: Type.Object({
        pattern: Type.String({ minLength: 1, description: "Regular expression to match against each line" }),
        path: Type.Optional(Type.String({ description: "Directory to search (defaults to the learner's home)" })),
        include: Type.Optional(Type.String({ description: "Only files whose name matches this glob, e.g. *.ts" })),
        ignoreCase: Type.Optional(Type.Boolean()),
      }),
      executionMode: "sequential",
      execute: async (_id, input: any) => {
        let regex: RegExp;
        try {
          regex = new RegExp(String(input?.pattern ?? ""), input?.ignoreCase ? "i" : "");
        } catch (err) {
          return errorResult("Bad regular expression: " + (err instanceof Error ? err.message : String(err)));
        }
        const root = resolveLearnerPath(String(input?.path ?? "~"));
        const denied = refusal(root);
        if (denied) return errorResult(denied);
        const include = typeof input?.include === "string" && input.include.trim() ? input.include.trim() : undefined;
        const includeRe = include ? new RegExp("^" + include.replace(/[.+^$()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$", "i") : undefined;

        const hits: string[] = [];
        let visited = 0;
        const started = Date.now();

        const walk = async (dir: string): Promise<void> => {
          if (hits.length >= MAX_MATCHES || visited > 4000 || Date.now() - started > WALK_TIMEOUT_MS) return;
          let entries;
          try {
            entries = await fs.readdir(dir, { withFileTypes: true });
          } catch {
            return;
          }
          for (const entry of entries) {
            if (hits.length >= MAX_MATCHES) return;
            if (entry.name.startsWith(".") && entry.name !== ".env.example") continue;
            const full = path.join(dir, entry.name);
            if (refusal(full)) continue;
            if (entry.isDirectory()) {
              if (SKIP_DIRS.has(entry.name.toLowerCase())) continue;
              await walk(full);
              continue;
            }
            if (!entry.isFile()) continue;
            if (includeRe && !includeRe.test(entry.name)) continue;
            visited++;
            if (visited > 4000) return;
            try {
              const stat = await fs.stat(full);
              if (stat.size > MAX_FILE_BYTES) continue;
              const text = await fs.readFile(full, "utf8");
              if (text.includes("\u0000")) continue;
              const lines = text.split("\n");
              for (let i = 0; i < lines.length && hits.length < MAX_MATCHES; i++) {
                if (!regex.test(lines[i])) continue;
                const line = lines[i].length > MAX_LINE_CHARS ? lines[i].slice(0, MAX_LINE_CHARS) + "…" : lines[i];
                hits.push(full + ":" + (i + 1) + ": " + line.trim());
              }
            } catch {
              /* unreadable file — skip */
            }
          }
        };

        await walk(root);
        if (hits.length === 0) return textResult("[no matches for /" + regex.source + "/ under " + root + "]");
        const tail = hits.length >= MAX_MATCHES ? "\n[stopped at " + MAX_MATCHES + " matches — narrow the pattern or the path]" : "";
        return textResult(hits.join("\n") + tail, { count: hits.length, root });
      },
    },

    find: {
      name: "find",
      label: "find",
      description: "Find files by NAME under a directory (glob, e.g. *.ts). Skips node_modules/.git/build noise. Capped at 200 results. Read-only.",
      parameters: Type.Object({
        pattern: Type.String({ minLength: 1, description: "Filename glob, e.g. *.ts or config.json" }),
        path: Type.Optional(Type.String({ description: "Directory to search (defaults to the learner's home)" })),
      }),
      executionMode: "sequential",
      execute: async (_id, input: any) => {
        const glob = String(input?.pattern ?? "").trim();
        if (!glob) return errorResult("A filename pattern is required.");
        const matcher = new RegExp(
          "^" + glob.replace(/[.+^$()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$",
          "i",
        );
        const root = resolveLearnerPath(String(input?.path ?? "~"));
        const denied = refusal(root);
        if (denied) return errorResult(denied);

        const found: string[] = [];
        const started = Date.now();
        const walk = async (dir: string): Promise<void> => {
          if (found.length >= MAX_MATCHES || Date.now() - started > WALK_TIMEOUT_MS) return;
          let entries;
          try {
            entries = await fs.readdir(dir, { withFileTypes: true });
          } catch {
            return;
          }
          for (const entry of entries) {
            if (found.length >= MAX_MATCHES) return;
            if (entry.name.startsWith(".") && entry.name !== ".env.example") continue;
            const full = path.join(dir, entry.name);
            if (refusal(full)) continue;
            if (entry.isDirectory()) {
              if (SKIP_DIRS.has(entry.name.toLowerCase())) continue;
              await walk(full);
            } else if (matcher.test(entry.name)) {
              found.push(full);
            }
          }
        };
        await walk(root);
        if (!found.length) return textResult("[no files matching " + glob + " under " + root + "]");
        return textResult(found.join("\n"), { count: found.length, root });
      },
    },
  };
}
