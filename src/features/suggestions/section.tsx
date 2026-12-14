import { getFriendSuggestions } from "@/features/suggestions/load";
import { SuggestionList } from "@/features/suggestions/list";

// "People you might know" at the bottom of the Feed, loaded on its own so it
// never holds up the posts. `reveal` is whether the Feed opened as the Sunday
// reveal, when it waits for the posts to finish unveiling.
export async function FeedSuggestions({ reveal, className }: { reveal: Promise<boolean>; className?: string }) {
  const [suggestions, revealing] = await Promise.all([getFriendSuggestions(), reveal]);
  return <SuggestionList suggestions={suggestions} duringReveal={revealing} className={className} />;
}
