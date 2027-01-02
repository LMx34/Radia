// How the agent's tools write their answers: compact text, as every
// character is paid for, and never more than MAX_ANSWER. Pure.

const MAX_ANSWER = 20_000;
const CUT = "\n[This answer was too long and has been cut here. Ask for less at a time.]";

export function limitAnswer(text: string): string {
  if (text.length <= MAX_ANSWER) return text;
  return text.slice(0, MAX_ANSWER - CUT.length).toWellFormed() + CUT;
}

// Rows as comma-separated lines under one line of headings, so the headings
// aren't repeated for every row.
export function asTable(rows: readonly Record<string, unknown>[]): string {
  if (rows.length === 0) return "(none)";
  const headings = Object.keys(rows[0]);
  return [headings.join(","), ...rows.map((row) => headings.map((heading) => cell(row[heading])).join(","))].join("\n");
}

function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

// Postgres can't store a null character, or half of an emoji (which cutting
// text can leave).
export const storable = (text: string) => text.replaceAll("\0", "").toWellFormed();
