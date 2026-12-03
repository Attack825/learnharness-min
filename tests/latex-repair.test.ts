import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { repairLatexControls } from "../src/latex-repair.ts";

// Built by char code on purpose: these are the characters JSON escapes eat,
// and writing them literally here would repeat the very confusion under test.
const SLASH = String.fromCharCode(92);
const FF = String.fromCharCode(12); // what "\\f" becomes
const BS = String.fromCharCode(8); // what "\\b" becomes

describe("latex control repair", () => {
  it("restores a damaged command inside inline math", () => {
    const damaged = "$" + SLASH + "sum " + FF + "rac{1}{n^s}$";
    assert.equal(repairLatexControls(damaged), "$" + SLASH + "sum " + SLASH + "frac{1}{n^s}$");
  });

  it("restores several commands and leaves text outside math alone", () => {
    // The damage REPLACES the backslash: "\frac" arrives as FF + "rac".
    const damaged = "系数 $" + FF + "rac{a}{b}$ 与 $" + BS + "eta$";
    assert.equal(repairLatexControls(damaged), "系数 $" + SLASH + "frac{a}{b}$ 与 $" + SLASH + "beta$");
  });

  it("never touches prose", () => {
    const prose = "普通文本 " + FF + " 不是公式";
    assert.equal(repairLatexControls(prose), prose);
  });

  it("leaves newlines alone (too ambiguous to guess)", () => {
    const text = "$a" + String.fromCharCode(10) + "b$";
    assert.equal(repairLatexControls(text), text);
  });

  it("is a no-op on clean text", () => {
    const clean = "$" + SLASH + "frac{1}{2}$ 和 $x^2$";
    assert.equal(repairLatexControls(clean), clean);
  });
});
