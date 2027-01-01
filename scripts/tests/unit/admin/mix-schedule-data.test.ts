// loadMixSchedule (@/features/admin/data): the nine weeks from
// admin_mix_schedule(), asked for as the logged-in person.
import { beforeEach, expect, it, vi } from "vitest";
import { loadMixSchedule } from "@/features/admin/data";
import { database } from "./database";
import { asRow, weeksWith } from "./schedule";

vi.mock("@/lib/supabase/server", () => import("./database"));
vi.mock("@/lib/supabase/admin", () => import("./database"));

const WEEKS = weeksWith({ 1: { confirmed: false }, 2: { confirmed: false, prompt: null } });

beforeEach(() => {
  database.reset();
});

it("gives every week in the order the database does, empty ones included", async () => {
  database.answer("admin_mix_schedule", WEEKS.map(asRow));
  expect(await loadMixSchedule()).toEqual(WEEKS);
});

it("asks once, with the logged-in person's own client", async () => {
  database.answer("admin_mix_schedule", WEEKS.map(asRow));
  await loadMixSchedule();
  expect(database.calls).toEqual([{ name: "admin_mix_schedule", args: {} }]);
  expect(database.secretKeyUses).toBe(0);
});

it("throws when the function fails", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  database.fail("admin_mix_schedule", { code: "42501", message: "Admins only" });
  expect(await loadMixSchedule().catch((thrown: unknown) => thrown)).toBeInstanceOf(Error);
});
