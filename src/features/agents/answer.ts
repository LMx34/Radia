import "server-only";
import type { ContentBlock, MessageParam, ToolResultBlockParam } from "@anthropic-ai/sdk/resources/messages";
import { createAdminClient } from "@/lib/supabase/admin";
import { callClaude, CHAT_MODEL, ClaudeError, claudeMode, SENT_EVERY_TIME } from "./claude";
import { costInMicrodollars } from "./cost";
import { LAST_CALL_MS, MAX_ANSWER_TOKENS, MAX_CHAT_TOKENS, MAX_QUESTION, MAX_ROUNDS, MAX_TITLE, STOP_MS } from "./limits";
import { lookingAt } from "./looking";
import { canonical, isAnswer, isEmpty, isQuestion, mostTokens, questionContent, roughTokens, textOf, titleOf } from "./messages";
import { testReply } from "./test-reply";
import { storable } from "./text";
import { runAgentTool } from "./tools";

// Answers a question in a chat: saves it, then asks Claude, runs what it
// wants to look up and asks again, until there's an answer. Each finished step
// is saved as it's done, so nothing is lost if it stops, and "Try again" (a
// null question) carries on from there.
//
// Nothing that's asked or answered is ever logged.

export type ChatEvent =
  | { type: "chat"; id: string }
  | { type: "text"; text: string }
  | { type: "looking"; what: string }
  | { type: "done"; cents: number }
  | { type: "problem"; message: string; canRetry: boolean };

type Input = { chatId: string | null; question: string | null; askedBy: string; send: (event: ChatEvent) => void };
type Send = Input["send"];

// Why it stopped, in words for the person.
class Problem extends Error {
  constructor(
    message: string,
    readonly canRetry: boolean,
  ) {
    super(message);
  }
}

export async function answerQuestion({ send, ...input }: Input): Promise<void> {
  // The page may have gone. What's being done is still finished and saved.
  const tell: Send = (event) => {
    try {
      send(event);
    } catch {}
  };
  try {
    tell({ type: "done", cents: (await answer(input, tell)) / 10_000 });
  } catch (error) {
    if (!(error instanceof Problem)) console.error("Answering in a Radia Agents chat failed");
    const { message, canRetry } = error instanceof Problem ? error : new Problem("Something went wrong. Please try again.", true);
    tell({ type: "problem", message, canRetry });
  }
}

// Gives what the whole answer cost, in millionths of a US dollar.
async function answer({ chatId, question, askedBy }: Omit<Input, "send">, tell: Send): Promise<number> {
  const began = Date.now();
  if (claudeMode() === "off") throw new Problem("Radia Agents isn’t set up yet: it needs a key for Claude.", false);

  if (question === null ? chatId === null : !question.trim()) throw new Problem("Please write a question first.", false);
  if (question !== null && question.length > MAX_QUESTION) {
    throw new Problem(`That question is too long. It can be up to ${MAX_QUESTION.toLocaleString("en-AU")} characters.`, false);
  }
  if (question !== null && chatId !== null && roughTokens((await readChat(chatId)).messages) >= MAX_CHAT_TOKENS) {
    throw new Problem("This chat has reached its longest, as all of it is sent with every question. Please start a new one.", false);
  }

  const chat = await startAnswer(chatId, question === null ? null : storable(question), askedBy, began);
  tell({ type: "chat", id: chat.chatId });
  try {
    return await writeAnswer(chat, askedBy, question === null, began, tell);
  } finally {
    // If this fails, the chat frees itself after 6 minutes.
    await call("finish an answer", "agent_finish_answer", { p_chat_id: chat.chatId, p_answer_id: chat.answerId });
  }
}

type Chat = { chatId: string; answerId: string };

async function writeAnswer(chat: Chat, askedBy: string, carryingOn: boolean, began: number, tell: Send): Promise<number> {
  const { messages, spent: earlier, questionAt } = await readChat(chat.chatId);
  if (messages.length === 0) throw new Problem("This chat has been deleted.", false);
  if (isAnswer(messages[messages.length - 1])) throw new Problem("That question has already been answered. Reload the page to see it.", false);

  const planFor = carryingOn ? await whoAsked(chat.chatId, questionAt, askedBy) : askedBy;
  const signal = AbortSignal.timeout(Math.max(STOP_MS - (Date.now() - began), 1));
  let spent = earlier;
  let written = false;
  for (let rounds = 0; ; rounds += 1) {
    if (Date.now() - began >= LAST_CALL_MS) throw new Problem("This is taking a while, so it stopped here. What it found is kept: try again to carry on.", true);

    // Words from one step to the next are separate paragraphs.
    let started = false;
    const reply = await ask(messages, signal, (text) => {
      if (!text) return;
      tell({ type: "text", text: written && !started ? `\n\n${text}` : text });
      started = true;
    });
    written ||= started;
    spent += reply.microdollars;
    // Claude refuses a blank text if it is sent back, so one is never kept. (It
    // ignores them when it checks that the chat so far is unchanged.)
    const kept = reply.content.filter((block) => block.type !== "text" || storable(block.text).trim());
    const message = { role: "assistant" as const, content: canonical(kept) };
    // It was paid for, so its cost is kept with the question even though what
    // it wrote isn't.
    const giveUp = async (why: string, canRetry: boolean): Promise<never> => {
      if (reply.microdollars > 0) await saveMessages(chat, [{ role: "assistant", content: [], microdollars: reply.microdollars }]);
      throw new Problem(why, canRetry);
    };

    if (reply.stop_reason === "end_turn" || reply.stop_reason === "stop_sequence") {
      // (Claude can't be sent an empty message, so one is never kept.)
      if (!textOf(message.content) || !isAnswer(message)) return giveUp("The agent stopped without an answer. Please try again.", true);
      await addMessages(chat, [{ ...message, microdollars: reply.microdollars }]);
      return spent;
    }
    if (reply.stop_reason === "refusal") return giveUp("The agent can’t help with that one. Try asking it another way, or start a new chat.", false);
    if (reply.stop_reason === "max_tokens") return giveUp("The answer was cut off because it was too long. Try again, or ask for something shorter.", true);
    // Only a finished request to look something up is ever run.
    if (reply.stop_reason !== "tool_use") return giveUp("The answer didn’t finish. Please try again.", true);
    if (rounds === MAX_ROUNDS) {
      return giveUp(`That needed more than ${MAX_ROUNDS} look-ups, so it stopped here. What it found is kept: try again to carry on.`, true);
    }

    const results: ToolResultBlockParam[] = [];
    for (const block of message.content) {
      if (block.type !== "tool_use") continue;
      tell({ type: "looking", what: lookingAt(block.name, block.input) });
      const { ok, content } = await runAgentTool(block.name, block.input, { chatId: chat.chatId, askedBy: planFor });
      results.push({ type: "tool_result", tool_use_id: block.id, content, ...(ok ? {} : { is_error: true }) });
    }
    const found = { role: "user" as const, content: canonical(results) };
    await addMessages(chat, [{ ...message, microdollars: reply.microdollars }, { ...found, microdollars: null }]);
    messages.push(message, found);
  }
}

// --- Claude, and what it costs ---------------------------------------------------

type Reply = { content: ContentBlock[]; stop_reason: string | null; microdollars: number };

async function ask(messages: MessageParam[], signal: AbortSignal, onText: (text: string) => void): Promise<Reply> {
  if (claudeMode() !== "real") return { ...(await testReply(messages, onText)), microdollars: 0 };

  // The dearest it can be: everything sent written to the cache, and the
  // longest answer. (The extra is what Claude adds around messages and tools.)
  const most = costInMicrodollars(CHAT_MODEL, {
    input_tokens: 0,
    cache_creation_input_tokens: mostTokens(SENT_EVERY_TIME, messages) + 1_000,
    output_tokens: MAX_ANSWER_TOKENS,
  });
  const { data: paidFrom, error } = await call("set money aside", "agent_set_aside", { p_purpose: "chat", p_model: CHAT_MODEL, p_max_microdollars: most });
  if (error) throw new Problem("The spending limit couldn’t be checked, so nothing was sent to Claude. Please try again.", true);
  if (!paidFrom) throw new Problem(`Chat’s share of this month’s money is used up. It starts again on ${startOfNextMonth()}.`, false);

  const settle = (microdollars: number) => call("settle what a call cost", "agent_settle", { p_id: paidFrom, p_microdollars: microdollars });
  try {
    const { content, stop_reason, usage } = await callClaude({ messages, maxTokens: MAX_ANSWER_TOKENS, onText, signal });
    const microdollars = costInMicrodollars(CHAT_MODEL, usage);
    await settle(microdollars);
    return { content, stop_reason, microdollars };
  } catch (thrown) {
    if (!(thrown instanceof ClaudeError)) throw thrown;
    // One that broke off part-way was paid for, but it never said how much,
    // so everything set aside for it still counts.
    if (thrown.turnedAway) await settle(0);
    throw new Problem(WHAT_HAPPENED[thrown.reason], true);
  }
}

const WHAT_HAPPENED = {
  busy: "Claude is busy just now. Please try again in a minute.",
  refused: "Claude turned that down. If it keeps happening, a co-owner needs to check Radia’s account with Claude, such as its monthly limit.",
  key: "Claude didn’t accept Radia’s key. A co-owner needs to check it, then you can try again.",
  broke: "The connection to Claude broke off. Please try again.",
} as const;

function startOfNextMonth(): string {
  const brisbane = new Date(Date.now() + 10 * 60 * 60_000);
  const next = Date.UTC(brisbane.getUTCFullYear(), brisbane.getUTCMonth() + 1, 1);
  return new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", timeZone: "UTC" }).format(next);
}

// --- The chat in the database ------------------------------------------------------

type DatabaseError = { code?: string; message: string };

// Calls one of the app server's own functions. An error is given back, never
// thrown, and only its code is logged: its words could repeat the chat.
async function call(what: string, name: string, args: Record<string, unknown>): Promise<{ data: unknown; error: DatabaseError | null }> {
  let answered: { data: unknown; error: DatabaseError | null };
  try {
    answered = await createAdminClient().rpc(name as never, args as never);
  } catch {
    answered = { data: null, error: { message: "It couldn't be reached" } };
  }
  if (answered.error && !EXPECTED.has(answered.error.code ?? "")) console.error(`Radia Agents couldn't ${what}:`, answered.error.code ?? "unreachable");
  return answered;
}
// Someone else is asking, the chat has gone, or this answer isn't its own any more.
const EXPECTED = new Set(["55006", "P0002", "55000"]);

async function startAnswer(chatId: string | null, question: string | null, askedBy: string, now: number): Promise<Chat> {
  const { data, error } = await call("start an answer", "agent_start_answer", {
    p_chat_id: chatId,
    p_asked_by: askedBy,
    p_title: question === null ? null : titleOf(question, MAX_TITLE),
    p_content: question === null ? null : canonical(questionContent(question, now)),
  });
  // Nothing was saved, so only carrying on can be tried again as it is.
  const canRetry = question === null;
  if (error?.code === "55006") throw new Problem("The agent is still answering in this chat. Please wait for it to finish.", canRetry);
  if (error?.code === "P0002") throw new Problem("This chat has been deleted.", false);
  if (error?.code === "42501") throw new Problem("Only Radia’s admins can ask.", false);
  const row = (data as { chat_id: string; answer_id: string }[] | null)?.[0];
  if (error || !row) throw new Problem("Your question couldn’t be saved. Please try again.", canRetry);
  return { chatId: row.chat_id, answerId: row.answer_id };
}

// The chat as it has gone so far, what the question it's on has cost, and that
// question's position in the chat.
async function readChat(chatId: string): Promise<{ messages: MessageParam[]; spent: number; questionAt: number }> {
  const { data, error } = await call("read a chat", "agent_read_chat", { p_chat_id: chatId });
  if (error) throw new Problem("The chat couldn’t be loaded. Please try again.", true);
  const rows = (data ?? []) as { position: number; role: MessageParam["role"]; content: MessageParam["content"]; microdollars: number | null }[];
  const all = rows.map(({ role, content }) => canonical({ role, content }) as MessageParam);
  const question = all.findLastIndex(isQuestion);
  return {
    messages: all.filter((message) => !isEmpty(message)),
    spent: rows.slice(question + 1).reduce((sum, { microdollars }) => sum + (microdollars ?? 0), 0),
    questionAt: rows[question]?.position ?? 0,
  };
}

// "Try again" can be pressed by any admin, but a plan belongs to whoever asked
// for it. If they've gone, or aren't an admin now, it's whoever carried on.
async function whoAsked(chatId: string, position: number, carriedOnBy: string): Promise<string> {
  const db = createAdminClient();
  const question = await db.from("agent_messages").select("asked_by").eq("chat_id", chatId).eq("position", position).maybeSingle();
  const asker = question.data?.asked_by;
  const admin = asker && asker !== carriedOnBy ? await db.from("admins").select("user_id").eq("user_id", asker).maybeSingle() : null;
  const error = question.error ?? admin?.error;
  if (error) {
    console.error("Radia Agents couldn't look up who asked:", error.code);
    throw new Problem("The chat couldn’t be loaded. Please try again.", true);
  }
  return admin?.data?.user_id ?? carriedOnBy;
}

type Step = (MessageParam & { microdollars: number | null })[];
const saveMessages = ({ chatId, answerId }: Chat, messages: Step) =>
  call("save a step", "agent_add_messages", { p_chat_id: chatId, p_answer_id: answerId, p_messages: messages });

async function addMessages(chat: Chat, messages: Step): Promise<void> {
  const { error } = await saveMessages(chat, messages);
  if (error?.code === "55000") throw new Problem("This chat was deleted, or carried on somewhere else, so this answer stopped.", false);
  if (error) throw new Problem("The answer couldn’t be saved. Please try again.", true);
}
