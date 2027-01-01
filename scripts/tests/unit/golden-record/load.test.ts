// Loading how many golden records each pick has
// (src/features/golden-record/load.ts).
import { beforeEach, expect, it, vi } from "vitest";
import * as admin from "@/lib/supabase/admin";
import { getGoldenRecordCounts } from "@/features/golden-record/load";
import { fake } from "../support/fake-supabase";

const COUNTS = "rpc:golden_record_counts";
const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const asked = () => fake().callsFor(COUNTS).filter((call) => call.method === "rpc").map((call) => (call.args[0] as { pick_ids: string[] }).pick_ids);
const ANSWER = { data: [{ pick_id: id(1), golden_records: 3 }, { pick_id: id(2), golden_records: 1 }] };

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

it("gives each pick's total, by its ID", async () => {
  fake().answer(COUNTS, ANSWER);
  const counts = await getGoldenRecordCounts([id(1), id(2)]);
  expect([...counts]).toEqual([[id(1), 3], [id(2), 1]]);
  expect(asked()).toEqual([[id(1), id(2)]]);
});

it("asks with your own login, never the server's key", async () => {
  const serverKey = vi.spyOn(admin, "createAdminClient");
  fake().answer(COUNTS, ANSWER);
  expect((await getGoldenRecordCounts([id(1)])).get(id(1))).toBe(3);
  expect(serverKey).not.toHaveBeenCalled();
});

it("never asks about more than 200 picks at once", async () => {
  fake().answer(COUNTS, ANSWER);
  const counts = await getGoldenRecordCounts(Array.from({ length: 201 }, (_, index) => id(index + 1)));
  expect(counts.get(id(1))).toBe(3);
  expect(asked()[0]).toHaveLength(200);
  expect(asked().every((ids) => ids.length <= 200)).toBe(true);
});

it("doesn't ask when there are no picks", async () => {
  expect((await getGoldenRecordCounts([])).size).toBe(0);
  expect(asked()).toEqual([]);
  await getGoldenRecordCounts([id(1)]);
  expect(asked()).toEqual([[id(1)]]);
});

it("gives no counts when they can't be loaded", async () => {
  fake().answer(COUNTS, { error: { code: "XX000", message: "down" } }, ANSWER);
  expect((await getGoldenRecordCounts([id(1)])).size).toBe(0);
  expect((await getGoldenRecordCounts([id(1)])).size).toBe(2);
});
