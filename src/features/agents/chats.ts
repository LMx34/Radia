import "server-only";
import type { MessageParam } from "@anthropic-ai/sdk/resources/messages";
import { z } from "zod";
import { loadRows } from "@/features/admin/data/call";
import { createClient } from "@/lib/supabase/server";
import { answerBlocks, isAnswer, isEmpty, isQuestion, questionText, textOf } from "./messages";
import type { Turn } from "./turns";

// The chats and plans, loaded as the logged-in person, so the database checks
// for itself that they're an admin. (The generated types say nothing can be
// null, but whoever's account has gone is.)

export type ChatSummary = { id: string; title: string; startedBy: string | null; startedByName: string | null; lastMessageAt: string; answering: boolean };

// The latest 100, newest activity first.
export async function loadChats(): Promise<ChatSummary[]> {
  const rows = await loadRows(await createClient(), "the chats", "agent_list_chats", undefined as never);
  return rows.map((chat) => ({
    id: chat.id, title: chat.title, startedBy: chat.started_by, startedByName: chat.started_by_name, lastMessageAt: chat.last_message_at, answering: chat.answering,
  }));
}

// A chat as it's read: each question with its answer, without the look-ups.
// Null if there's no such chat.
export async function loadChat(id: string): Promise<Turn[] | null> {
  if (!z.guid().safeParse(id).success) return null;
  const rows = await loadRows(await createClient(), "a chat", "agent_read_chat", { p_chat_id: id });
  if (rows.length === 0) return null;
  const turns: Turn[] = [];
  for (const row of rows) {
    const message = { role: row.role, content: row.content } as unknown as MessageParam;
    if (isQuestion(message)) {
      turns.push({ question: questionText(message), askedBy: row.asked_by_name, answer: "", cents: 0, finished: false });
      continue;
    }
    const turn = turns.at(-1);
    if (!turn || message.role !== "assistant") continue;
    turn.cents += ((row.microdollars as number | null) ?? 0) / 10_000;
    if (isEmpty(message)) continue;
    turn.answer = [turn.answer, textOf(answerBlocks(message))].filter(Boolean).join("\n\n");
    turn.finished = isAnswer(message);
  }
  return turns;
}

export type Plan = { id: string; title: string; plan: string; chatId: string | null; askedBy: string | null; askedByName: string | null; updatedAt: string };

// The latest change first.
export async function loadPlans(): Promise<Plan[]> {
  const rows = await loadRows(await createClient(), "the plans", "agent_list_plans", undefined as never);
  return rows.map((plan) => ({
    id: plan.id, title: plan.title, plan: plan.plan, chatId: plan.chat_id, askedBy: plan.asked_by, askedByName: plan.asked_by_name, updatedAt: plan.updated_at,
  }));
}
