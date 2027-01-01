"use server";

import { refresh } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "./access";
import { checkMixPrompt } from "./mix-schedule";

// Changing the Midweek Mix's prompt schedule. Each checks for an admin before
// anything else, and the database's functions check again as the logged-in
// person. They also decide what a week's state allows, as the page could have
// been open for a while.

type Result = { error?: string };

// What a refusal from the database means (see the mix_schedule migration).
const REFUSALS: Record<string, string> = {
  "55000": "This week has changed since you opened the page. Refresh to see it as it is now.",
  "22023": "That week or prompt can’t be used. Refresh the page and try again.",
};
const BAD_DATE: Result = { error: "That week couldn’t be read. Refresh the page and try again." };

const isDate = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

// Shows the page's new state, or says what went wrong. Only the code is
// logged: the rest of an error can quote the prompt.
function finish(what: string, error: { code: string } | null): Result {
  if (error) {
    console.error(`${what} failed:`, error.code);
    return { error: REFUSALS[error.code] ?? "That didn’t save. Please try again." };
  }
  refresh();
  return {};
}

// Saves a week's draft, or clears it if the words are blank.
export async function saveMixDraft(opensOn: string, prompt: string): Promise<Result> {
  await requireAdmin();
  if (!isDate(opensOn)) return BAD_DATE;
  const checked = checkMixPrompt(prompt);
  if (!checked.ok) return { error: checked.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_save_mix_draft", { p_opens_on: opensOn, p_prompt: checked.prompt });
  return finish("Saving a Midweek Mix draft", error);
}

// Saves these words and confirms them, in one step. If the week's Tuesday has
// started, its mix opens at once.
export async function confirmMixPrompt(opensOn: string, prompt: string): Promise<Result> {
  await requireAdmin();
  if (!isDate(opensOn)) return BAD_DATE;
  const checked = checkMixPrompt(prompt);
  if (!checked.ok) return { error: checked.error };
  if (!checked.prompt) return { error: "Write a prompt first." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_confirm_mix_prompt", { p_opens_on: opensOn, p_prompt: checked.prompt });
  return finish("Confirming a Midweek Mix prompt", error);
}

// Moves a confirmed prompt that hasn't opened back to draft, keeping its words.
export async function unconfirmMixPrompt(opensOn: string): Promise<Result> {
  await requireAdmin();
  if (!isDate(opensOn)) return BAD_DATE;

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_unconfirm_mix_prompt", { p_opens_on: opensOn });
  return finish("Moving a Midweek Mix prompt back to draft", error);
}
