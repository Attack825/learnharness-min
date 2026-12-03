import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { fileTools, resolveLearnerPath } from "../src/file-tools.ts";
import { compressTool } from "../src/tools.ts";

const work = fs.mkdtempSync(path.join(os.tmpdir(), "lh-min-files-"));

before(() => {
  fs.mkdirSync(path.join(work, "src"), { recursive: true });
  fs.mkdirSync(path.join(work, "node_modules", "pkg"), { recursive: true });
  fs.writeFileSync(path.join(work, "src", "alpha.ts"), "export const alpha = 1;\nexport const beta = 2;\n");
  fs.writeFileSync(path.join(work, "README.md"), "# demo\nthe word lookup appears here\n");
  fs.writeFileSync(path.join(work, ".env"), "SECRET=1\n");
  fs.writeFileSync(path.join(work, "node_modules", "pkg", "index.js"), "lookup noise\n");
});

after(() => fs.rmSync(work, { recursive: true, force: true }));

const tools = fileTools();
const run = (name: string, input: unknown) => tools[name].execute("t", input as never);

describe("local file tools", () => {
  it("reads a file with a line range", async () => {
    const result = await run("read", { path: path.join(work, "src", "alpha.ts"), offset: 2, limit: 1 });
    assert.equal(result.isError, undefined);
    assert.match(String((result.content[0] as { text?: string }).text), /export const beta = 2;/);
    assert.match(String((result.content[0] as { text?: string }).text), /lines 2-2 of 3/);
  });

  it("refuses an environment file", async () => {
    const result = await run("read", { path: path.join(work, ".env") });
    assert.equal(result.isError, true);
    assert.match(String((result.content[0] as { text?: string }).text), /environment file/);
  });

  it("refuses a credential directory", async () => {
    const result = await run("ls", { path: path.join(os.homedir(), ".ssh") });
    assert.match(String((result.content[0] as { text?: string }).text), /protected location/);
  });

  it("lists a directory and skips nothing it should show", async () => {
    const result = await run("ls", { path: work });
    const text = String((result.content[0] as { text?: string }).text);
    assert.match(text, /src\//);
    assert.match(text, /README\.md/);
    assert.doesNotMatch(text, /\.env/);
  });

  it("greps contents and skips node_modules", async () => {
    const result = await run("grep", { pattern: "lookup", path: work });
    const text = String((result.content[0] as { text?: string }).text);
    assert.match(text, /README\.md:2/);
    assert.doesNotMatch(text, /node_modules/);
  });

  it("finds files by name", async () => {
    const result = await run("find", { pattern: "*.ts", path: work });
    assert.match(String((result.content[0] as { text?: string }).text), /alpha\.ts/);
  });

  it("resolves ~ and relative paths against the home directory", () => {
    assert.equal(resolveLearnerPath("~"), os.homedir());
    assert.equal(resolveLearnerPath("notes/a.md"), path.resolve(os.homedir(), "notes/a.md"));
  });
});

describe("compress tool", () => {
  const ctx = {
    session: { plan: { nodes: [{ id: "zeros", title: "零点" }], edges: [], mermaid: "" }, messages: [] },
    setPlan() {},
  } as never;

  it("refuses an unknown nodeId instead of posing", async () => {
    const result = await compressTool(ctx).execute("c1", {
      nodeId: "nope",
      prompt: "压一下",
      reference: "零点都在临界线上",
      mustInclude: ["零点", "临界线"],
    });
    assert.equal(result.isError, true);
    assert.match(String((result.content[0] as { text?: string }).text), /Unknown nodeId/);
  });

  it("poses a terminating question for a valid node", async () => {
    const result = await compressTool(ctx).execute("c2", {
      nodeId: "zeros",
      prompt: "压一下",
      reference: "零点都在临界线上",
      mustInclude: ["零点", "临界线"],
    });
    assert.equal(result.terminate, true);
    assert.equal(result.details, null);
  });
});