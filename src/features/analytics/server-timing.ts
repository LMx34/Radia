import "server-only";
import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { MAX_TIMING_MS, type TimingKind } from "@/features/analytics/timings";

// Times an API route for the admin centre's Performance page. Call it when
// the route starts its real work (after the login and input checks), then
// call the function it returns with whether the answer was a success. The
// timing is stored after the answer has gone (after()), with the person's
// own login, so it never delays anyone, and a failure to store it only
// gets logged.
export function startServerTiming(kind: TimingKind) {
  const started = performance.now();
  // `detail` says more, such as which keys a song lookup used ("user",
  // "app-quota"…; see src/features/spotify/lookups.ts).
  return async (ok: boolean, detail?: string | null) => {
    const ms = Math.min(MAX_TIMING_MS, Math.max(0, Math.round(performance.now() - started)));
    const supabase = await createClient();
    after(async () => {
      const { error } = await supabase.rpc("record_timings", {
        p_events: [{ kind, ms, ok, detail: detail ?? null }],
      });
      if (error) console.error("Recording a timing failed:", error.code, error.message);
    });
  };
}
