import "server-only";
import { StoryBar } from "./bar-view";
import { loadStoryBar } from "./load-bar";

// The Midweek Mix's story bar for the top of the Feed, loaded as the
// signed-in person. Nothing at all if no prompt has opened yet (or it
// couldn't be loaded: the Feed carries on). `reveal` is whether the Feed is
// playing the Sunday reveal (/feed?reveal=1), when the bar steps aside.
// Render it inside <Suspense>, as it reads the request and the clock.
export async function FeedMixBar({ reveal }: { reveal: Promise<boolean> }) {
  const [bar, revealing] = await Promise.all([loadStoryBar(), reveal]);
  if (bar.status !== "ready") return null;
  return <StoryBar bar={bar} reveal={revealing} />;
}
