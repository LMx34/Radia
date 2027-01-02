// Using the agent's tools the way Claude does: from their names and input
// schemas. The spec says what each tool can be asked for, not what its inputs
// are called, so the tests find them by what they're for (the section is the
// input that can be "overview", and so on).
import { expect } from "vitest";
import { AGENT_TOOLS, runAgentTool } from "@/features/agents/tools";

type Property = Record<string, unknown>;
export type Period = "30" | "90" | "all";

export function tool(name: string) {
  const found = AGENT_TOOLS.find((one) => one.name === name);
  expect(found, `there should be a tool called ${name}`).toBeDefined();
  return found!;
}

// Every value an input's schema lists as allowed.
function allowed(property: unknown): unknown[] {
  if (typeof property !== "object" || property === null) return [];
  return Object.entries(property).flatMap(([key, value]) => (key === "enum" ? (value as unknown[]) : key === "const" ? [value] : allowed(value)));
}

function input(name: string, what: string, matches: (key: string, property: Property) => boolean): { key: string; values: unknown[] } {
  const { properties = {} } = tool(name).input_schema as { properties?: Record<string, Property> };
  const found = Object.entries(properties).filter(([key, property]) => matches(key, property));
  expect(found.map(([key]) => key), `${name} should have one input for ${what}`).toHaveLength(1);
  return { key: found[0][0], values: allowed(found[0][1]) };
}

const FIGURES = "get_figures";
const SEARCH = "search_pull_requests";

export const sectionInput = () => input(FIGURES, "the section", (_key, property) => allowed(property).includes("overview"));
const periodInput = () => input(FIGURES, "the period", (_key, property) => allowed(property).some((value) => /^90(\D|$)/.test(String(value))));
const stateInput = () => input(SEARCH, "the state", (_key, property) => ["open", "merged"].every((state) => allowed(property).includes(state)));
const wordsInput = () => input(SEARCH, "the words", (key) => /word|text|query|search|term/i.test(key));
const fromInput = () => input(SEARCH, "the first date", (key) => /from|since|after|start/i.test(key));
const toInput = () => input(SEARCH, "the last date", (key) => /(^|_)to$|To$|until|before|end/.test(key));

export function figuresInput(section: string, period: Period): Record<string, unknown> {
  const { key, values } = periodInput();
  const value = values.find((one) => (period === "all" ? /all/i : new RegExp(`^${period}(\\D|$)`)).test(String(one)));
  expect(value, `get_figures should offer ${period}`).toBeDefined();
  return { [sectionInput().key]: section, [key]: value };
}
// An input that's right except for the period.
export const figuresForPeriod = (period: unknown) => ({ [sectionInput().key]: "overview", [periodInput().key]: period });

export const sqlInput = (sql: unknown) => ({ [input("query_analytics", "the SQL", (key) => /sql|query|select/i.test(key)).key]: sql });

export const numberInput = (number: unknown) => ({
  [input("read_pull_request", "the number", (_key, property) => property.type === "integer" || property.type === "number").key]: number,
});

export function searchInput({ words, state, from, to }: { words?: unknown; state?: unknown; from?: unknown; to?: unknown }) {
  return {
    ...(words === undefined ? {} : { [wordsInput().key]: words }),
    ...(state === undefined ? {} : { [stateInput().key]: state }),
    ...(from === undefined ? {} : { [fromInput().key]: from }),
    ...(to === undefined ? {} : { [toInput().key]: to }),
  };
}

export const figures = (section: string, period: Period) => runAgentTool(FIGURES, figuresInput(section, period));
export const query = (sql: unknown) => runAgentTool("query_analytics", sqlInput(sql));
export const search = (asked: Parameters<typeof searchInput>[0]) => runAgentTool(SEARCH, searchInput(asked));
export const read = (number: unknown) => runAgentTool("read_pull_request", numberInput(number));

// save_plan's inputs: the title, the plan's ID (to replace one) and the plan.
const PLANS = "save_plan";
const isPlanId = (key: string) => /id$/i.test(key);
const isTitle = (key: string) => /title|name/i.test(key);
export function planInput({ title, plan, id }: { title: string; plan: string; id?: string }) {
  const name = (what: string, matches: (key: string) => boolean) => input(PLANS, what, (key) => matches(key)).key;
  return {
    [name("the title", isTitle)]: title,
    [name("the plan", (key) => !isPlanId(key) && !isTitle(key))]: plan,
    ...(id === undefined ? {} : { [name("the plan's ID", isPlanId)]: id }),
  };
}
