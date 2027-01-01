// Shared by the Midweek Mix prompt schedule's tests: its nine weeks, and
// reading the schedule's table in a drawn page without fixing how it's built.
import type { MixScheduleWeek } from "@/features/admin/mix-schedule";
import { all, rowsOf, wordsOf, type Node } from "./outline";

const DAY = 86_400_000;

// Nine weeks from the week of Tuesday 5 January 2027, all confirmed.
export const TUESDAYS = ["2027-01-05", "2027-01-12", "2027-01-19", "2027-01-26", "2027-02-02", "2027-02-09", "2027-02-16", "2027-02-23", "2027-03-02"];
export const MONDAY = Date.parse("2027-01-04T12:00:00+10:00"); // the day before the first opens
export const WEDNESDAY = Date.parse("2027-01-06T12:00:00+10:00"); // the first is open
export const SATURDAY = Date.parse("2027-01-09T12:00:00+10:00"); // the first has closed

// Tuesday 00:00:00 to Friday 23:59:59 in Brisbane, as the database writes times.
export function week(opensOn: string, changes: Partial<MixScheduleWeek> = {}): MixScheduleWeek {
  const opens = Date.parse(`${opensOn}T00:00:00+10:00`);
  const stamp = (time: number) => new Date(time).toISOString().replace(".000Z", "+00:00");
  return { opensOn, opensAt: stamp(opens), closesAt: stamp(opens + 4 * DAY - 1000), prompt: `Prompt of ${opensOn}`, confirmed: true, ...changes };
}

// The nine weeks, with changes to some of them by their place (0 is this week).
export const weeksWith = (changes: Record<number, Partial<MixScheduleWeek>> = {}) => TUESDAYS.map((tuesday, index) => week(tuesday, changes[index]));

// A week as admin_mix_schedule() gives it.
export const asRow = (one: MixScheduleWeek) => ({
  opens_on: one.opensOn,
  opens_at: one.opensAt,
  closes_at: one.closesAt,
  prompt: one.prompt,
  confirmed: one.confirmed,
});

const HEADINGS = ["Release date", "Close date", "Prompt", "Status"];
const isSchedule = (table: Node) => {
  const headings = (rowsOf(table)[0] ?? []).map(wordsOf);
  return HEADINGS.every((heading, index) => headings[index] === heading);
};

// Every table on the page that is the schedule.
export const scheduleTables = (page: Node) => all(page, "table").filter(isSchedule);

const isTextBox = (one: Node) => one.tag === "textarea" || (one.tag === "input" && ["text", undefined].includes(one.attributes.type));
const isOff = (one: Node) => "disabled" in one.attributes || one.attributes["aria-disabled"] === "true";

// What a screen reader calls a text box.
function nameOf(page: Node, box: Node): string {
  const { id, "aria-label": label, "aria-labelledby": labelledBy } = box.attributes;
  if (labelledBy) return labelledBy.split(" ").map((one) => wordsOf(all(page, (node) => node.attributes.id === one)[0] ?? "")).join(" ");
  if (label) return label;
  const labels = all(page, "label").filter((one) => (id && one.attributes.for === id) || all(one, (node) => node === box).length > 0);
  return wordsOf(labels[0] ?? "").replace(wordsOf(box), "").trim();
}

export type ScheduleRow = {
  release: string;
  close: string;
  prompt: string; // the prompt cell's words
  status: string;
  box: { name: string; value: string } | null;
  buttons: Record<string, "on" | "off">;
};

// The schedule's rows, in order; [] if there's no schedule.
export function scheduleRows(page: Node): ScheduleRow[] {
  const [table] = scheduleTables(page);
  if (!table) return [];
  return all(table, "tr").slice(1).map((row) => {
    const [release, close, prompt, status] = all(row, (one) => one.tag === "td" || one.tag === "th").map(wordsOf);
    const box = all(row, isTextBox)[0];
    const value = box && (box.tag === "textarea" ? box.children.filter((child) => typeof child === "string").join("") : (box.attributes.value ?? ""));
    return {
      release,
      close,
      prompt,
      status,
      box: box ? { name: nameOf(page, box), value } : null,
      buttons: Object.fromEntries(all(row, "button").map((button) => [wordsOf(button), isOff(button) ? "off" : "on"])),
    };
  });
}

// The page without its schedule (the smallest part holding both its title and
// its table), nor anything left empty by taking it out. What's left is the
// page's figures, for the tests that were there before the schedule was.
export function withoutSchedule(page: Node): Node {
  const [table] = scheduleTables(page);
  if (!table) return page;
  const holders = all(page, (one) => wordsOf(one).includes("Prompt schedule") && all(one, (node) => node === table).length > 0);
  const block = holders.at(-1);
  if (!block) throw new Error('The schedule\'s table isn\'t under the title "Prompt schedule".');
  const without = (node: Node): Node => ({
    ...node,
    children: node.children.flatMap((child): (Node | string)[] => {
      if (typeof child === "string") return [child];
      if (child === block) return [];
      if (all(child, (one) => one === block).length === 0) return [child];
      const rest = without(child);
      return rest.children.length ? [rest] : [];
    }),
  });
  return without(page);
}
