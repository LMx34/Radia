// The monthly spending limit's settings. The database rules check that the
// database refuses at exactly these amounts (scripts/tests/database/rules.mjs).
import { expect, it } from "vitest";
import { AGENT_MONTHLY_LIMIT_USD, AGENT_REPORT_RESERVE_USD } from "@/config";

it("is US$10 a month, with US$3 of it kept for reports", () => {
  expect({ limit: AGENT_MONTHLY_LIMIT_USD, reserve: AGENT_REPORT_RESERVE_USD }).toEqual({ limit: 10, reserve: 3 });
});
