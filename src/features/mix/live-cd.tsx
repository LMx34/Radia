"use client";

import { useNow } from "@/features/reveal/clock";
import { MixCd } from "./cd";
import { mixState } from "./state";

// The CD on Home, kept in step with the clock: if Home is on screen when the
// mix closes, it turns silver then, without a refresh. (Prompts can't be read
// before they open, so one that opens meanwhile shows at the next refresh.)
// `serverNow` is the server's clock when the page was made, so the first
// frame matches the page the server sent.
export function LiveMixCd({
  prompt,
  serverNow,
}: {
  prompt: { opens_at: string | null; closes_at: string | null } | null;
  serverNow: number;
}) {
  const now = useNow(serverNow);
  return <MixCd state={mixState(prompt, now)} />;
}
