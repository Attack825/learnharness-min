/**
 * Repair LaTeX commands that a model emitted with an UNESCAPED backslash inside
 * a JSON tool argument.
 *
 * JSON treats \f, \b, \a, \v as escapes, so a model writing
 * `"$\\frac{1}{2}$"` as `"$\frac{1}{2}$"` loses the backslash and the
 * command arrives as U+000C + "rac". The damage is silent: the formula renders
 * as the word "rac".
 *
 * Only CONTROL characters inside a math span are touched, and only the four that
 * cannot plausibly mean anything in that position:
 *
 *   \f  \frac \forall …     \b  \beta \bar …     \a  \alpha …     \v  \vec …
 *
 * \n, \t and \r are deliberately NOT repaired: a newline inside display math
 * is legitimate, and `\n eq` cannot be told apart from a damaged `\neq`.
 * Those stay visible as damage rather than being guessed at.
 */

const CONTROL = /[\u0007\u0008\u000b\u000c]/g;

const RESTORE: Record<string, string> = {
  "\u0007": "\\a",
  "\u0008": "\\b",
  "\u000b": "\\v",
  "\u000c": "\\f",
};

function repairInside(span: string): string {
  return span.replace(CONTROL, (ch) => RESTORE[ch] ?? ch);
}

export function repairLatexControls(text: string): string {
  if (!text) return text;
  if (!CONTROL.test(text)) return text;
  CONTROL.lastIndex = 0;
  return text.replace(/\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g, (whole) => repairInside(whole));
}
