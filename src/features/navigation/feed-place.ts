// Your place on the Feed, within Radia: going to a post, a profile or Home and
// coming back returns you to the same post. It remembers which post, not how
// far down the page, because album covers load at different speeds and move
// the page about.
//
// It's kept in sessionStorage, so it lasts while Radia is open and is gone
// once it's been fully closed. (Separately, if iOS closes the Home Screen app
// in the background, src/features/navigation/resume.ts brings you back within
// 30 minutes.)

export const FEED_PLACE_KEY = "radia:feed-place";

export type FeedPlace = {
  revealAt: number; // the reveal the Feed was showing
  postId: string; // the post at the top of the screen
  offset: number; // how far its top was from the top of the screen
};

// Where to put you on arriving at the Feed:
//   - "top" when you've arrived from the reveal notification or Home's
//     banner (/feed?reveal=1, but not when coming back to it), or when a new
//     reveal has happened since you were last here;
//   - your place, when it's for the reveal the Feed is showing;
//   - "stay" (wherever Radia puts you anyway) when there's nothing to go on.
export function placeOnArrival({
  revealAt,
  fromRevealLink,
  comingBack,
  saved,
}: {
  revealAt: number;
  fromRevealLink: boolean;
  comingBack: boolean;
  saved: FeedPlace | null;
}): "top" | "stay" | FeedPlace {
  if (fromRevealLink && !comingBack) return "top";
  if (!saved) return "stay";
  return saved.revealAt === revealAt ? saved : "top";
}

export function readFeedPlace(): FeedPlace | null {
  try {
    const value: unknown = JSON.parse(window.sessionStorage.getItem(FEED_PLACE_KEY) ?? "null");
    if (
      value &&
      typeof value === "object" &&
      "revealAt" in value &&
      "postId" in value &&
      "offset" in value &&
      typeof value.revealAt === "number" &&
      typeof value.postId === "string" &&
      value.postId !== "" &&
      typeof value.offset === "number"
    ) {
      return { revealAt: value.revealAt, postId: value.postId, offset: value.offset };
    }
  } catch {
    // Unreadable or unavailable (private browsing): no place.
  }
  return null;
}

export function saveFeedPlace(place: FeedPlace) {
  try {
    window.sessionStorage.setItem(FEED_PLACE_KEY, JSON.stringify(place));
  } catch {
    // Not remembered; the Feed simply opens where Radia puts it.
  }
}

export function clearFeedPlace() {
  try {
    window.sessionStorage.removeItem(FEED_PLACE_KEY);
  } catch {
    // Nothing to clear.
  }
}
