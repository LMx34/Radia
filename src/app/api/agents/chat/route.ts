import { after, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/features/admin/access";
import { isDay } from "@/features/admin/dates";
import { answerQuestion, type ChatEvent } from "@/features/agents/answer";
import { MAX_QUESTION } from "@/features/agents/limits";
import { getCurrentUser } from "@/features/auth/current-user";

// Asks Radia Agents a question, or carries on with the last one (a null
// question). For admins only. The answer comes as it's written, one ChatEvent
// to a line, and is finished and saved even if the page is closed.

// The most Vercel's free plan allows (src/features/agents/limits.ts).
export const maxDuration = 300;

const BODY = z
  .object({
    chatId: z.guid().nullable(),
    question: z.string().max(MAX_QUESTION).refine((text) => text.trim() !== "").nullable(),
    // The weekly report a new chat is about.
    reportDate: z.string().refine(isDay).optional(),
  })
  .refine(({ chatId, question }) => chatId !== null || question !== null);

export async function POST(request: NextRequest): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Please log in again." }, { status: 401 });
  await requireAdmin(); // "not found" for anyone else

  const body = BODY.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "That isn’t a question." }, { status: 400 });

  const encoder = new TextEncoder();
  let listening = true;
  let working: Promise<void> | undefined;
  const lines = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: ChatEvent) => {
        if (listening) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      working = answerQuestion({ ...body.data, askedBy: user.id, send }).finally(() => {
        if (listening) controller.close();
      });
    },
    cancel() {
      listening = false;
    },
  });
  // Keeps the server running until it's done, whether or not the page is.
  after(() => working);
  return new Response(lines, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" },
  });
}
