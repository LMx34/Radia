// The people, posts, answers and times the tests in this folder share.
import type { Post } from "@/features/posts/card";
import type { PostComment } from "@/features/posts/comments";
import type { Liker } from "@/features/posts/likes";
import type { RackComment, RackLike } from "@/features/mix/load-rack";
import type { RackAnswer } from "@/features/mix/rack";
import type { StoryAudio } from "@/features/mix/story-audio";
import type { Row } from "@/lib/db/types";
import type { CommentGif } from "@/lib/gifs";
import { testUser } from "../support/user";

// Sunday 20 December 2026, 4pm in Brisbane: three hours after the reveal.
export const NOW = Date.parse("2026-12-20T06:00:00Z");
export const REVEALED = "2026-12-20T03:00:00+00:00";
export const minutesAgo = (minutes: number) => NOW - minutes * 60_000;

export const YOU: Liker & { name: string } = { id: testUser.id, name: testUser.displayName, photo: "you/me.jpg" };
export const SAM = { id: "56565656-5656-4565-8565-565656565656", name: "Sam", photo: "sam/face.jpg" };
export const ALEX = { id: "78787878-7878-4787-8787-787878787878", name: "Alex", photo: null };
export const RILEY = { id: "89898989-8989-4898-8898-898989898989", name: "Riley", photo: "riley/face.jpg" };
export const CASEY = { id: "9a9a9a9a-9a9a-49a9-89a9-9a9a9a9a9a9a", name: "Casey", photo: "casey/face.jpg" };
export const GHOST = { id: "abababab-abab-4bab-8bab-abababababab", name: null, photo: null }; // can't be seen
export const JORDAN = { id: "33333333-3333-4333-8333-333333333333", name: "Jordan", photo: "jordan/face.jpg" }; // whose post it is
type Person = { id: string; name: string | null; photo: string | null };

export const DANCE: CommentGif = { id: "3o7TKtnuHOHHUjR38Y", title: "Dance Party GIF", width: 480, height: 270 };
export const WAVE: CommentGif = { id: "l0MYt5jPR6QX5pnqM", title: null, width: 120, height: 90 };

export const PICK = "ffffffff-ffff-4fff-8fff-ffffffffffff";
export const COVER = "https://i.scdn.co/image/cover";

type Extra = { parentId?: string | null; gif?: CommentGif | null };
export const postComment = (id: string, by: Person, body: string, ago: number, extra: Extra = {}): PostComment => ({
  id,
  authorId: by.id,
  name: by.name,
  photo: by.photo,
  body,
  postedAt: minutesAgo(ago),
  parentId: null,
  gif: null,
  ...extra,
});

export const post = (changes: Partial<Post> = {}): Post => ({
  id: PICK,
  authorId: JORDAN.id,
  authorName: JORDAN.name,
  authorPhoto: JORDAN.photo,
  isYou: false,
  trackName: "HUMBLE.",
  artistName: "Kendrick Lamar",
  albumName: "DAMN.",
  albumArtUrl: COVER,
  spotifyUrl: "https://open.spotify.com/track/x",
  caption: "On repeat",
  viewer: YOU,
  likes: { likers: [] },
  comments: { list: [], now: NOW },
  ...changes,
});

export const PROMPT: Row<"mix_prompts"> = {
  id: "5b0c6a3e-1f2d-4c3b-9a8e-7d6c5b4a3f21",
  prompt: "A song for driving home at 2am",
  opens_on: "2026-12-15",
  opens_at: "2026-12-14T14:00:00+00:00",
  closes_at: "2026-12-18T13:59:59+00:00",
  confirmed: true,
  created_at: "2026-12-10T01:00:00+00:00",
};

export const SAMS_ANSWER = "a0000001-0000-4000-8000-000000000001";
export const RILEYS_ANSWER = "a0000002-0000-4000-8000-000000000002";
export const YOUR_ANSWER = "a0000003-0000-4000-8000-000000000003";

export const answer = (id: string, by: { id: string; name: string; photo: string | null }, title: string): RackAnswer => ({
  id,
  userId: by.id,
  name: by.name,
  photo: by.photo,
  trackId: `track-${title.toLowerCase().replaceAll(" ", "-")}`,
  title,
  artist: "The Killers",
  albumArt: COVER,
  explicit: false,
  createdAt: minutesAgo(600),
  mine: by.id === YOU.id,
  viewed: false,
});
export const SAMS = answer(SAMS_ANSWER, SAM, "Mr. Brightside");
export const RILEYS = answer(RILEYS_ANSWER, RILEY, "Midnight City");
export const YOURS = answer(YOUR_ANSWER, YOU, "Nightcall");

export const mixComment = (id: string, on: RackAnswer, by: Person, body: string, ago: number, extra: Extra = {}): RackComment => ({
  ...postComment(id, by, body, ago, extra),
  answerId: on.id,
});
export const mixLike = (on: RackAnswer, by: Person, ago: number): RackLike => ({
  answerId: on.id,
  userId: by.id,
  name: by.name,
  photo: by.photo,
  likedAt: minutesAgo(ago),
});

export const SILENT: StoryAudio = {
  status: "stopped",
  muted: false,
  start: () => {},
  toggle: () => {},
  stop: () => {},
  setMuted: () => {},
  watchProgress: () => () => {},
};
