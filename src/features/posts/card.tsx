import Image from "next/image";
import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { ExplicitBadge } from "@/components/explicit-badge";
import { GroupTags } from "@/features/people/group-tag";
import {
  CommentButton,
  CommentsPreview,
  PostComments,
  type PostComment,
} from "@/features/posts/comments";
import { LikeButton, LikeableCover, LikedBy, PostLikes, type Liker } from "@/features/posts/likes";
import { PreviewButton } from "@/features/pick/preview-button";
import { StreakFlame } from "@/features/streaks/flame";
import { postTint } from "@/features/pick/album-colour";
import type { GroupSummary } from "@/features/people/groups";
import { songCountLine, type SongCounts } from "@/features/posts/song-counts";
import { listenPillLabel } from "@/features/posts/listen-counts";

export type Post = {
  id: string;
  authorId: string;
  authorName: string;
  authorPhoto: string | null;
  isYou: boolean;
  // How many revealed weeks in a row they've picked (a flame from 2 up).
  streak?: number;
  // The groups you share with the person who picked it, shown as coloured tags.
  groups?: GroupSummary[];
  trackName: string;
  // Spotify marks the song explicit (an "E" beside the title).
  explicit?: boolean;
  artistName: string;
  albumName: string;
  albumArtUrl: string | null;
  // The cover's main colour (#rrggbb), for the post's tint, if it's known.
  albumColour?: string | null;
  spotifyUrl: string;
  previewSources?: string[]; // where to play the 30-second preview from, in order (see previewSourcesForPick)
  caption: string | null;
  // You, the person looking at it (for likes and comments).
  viewer?: Liker;
  // Who liked it, newest first (the database only shows the ones you're
  // allowed to see).
  likes?: { likers: Liker[] };
  // On the Feed: its comments, oldest first, which open in a sheet over the
  // Feed (the latest two show under the caption). `now` is for "2h ago".
  // (A post's own page lists its comments under the post instead.)
  comments?: { list: PostComment[]; now: number };
  // How many people on Radia picked the same song that week and before, for
  // the small line under the artist. `latestWeek` says "this week" rather
  // than "that week". Missing (say, if the counts didn't load): no line.
  songCounts?: SongCounts & { latestWeek: boolean };
  // How many different people (not the poster) have played its preview in
  // Radia, for the "4 listens" pill. Missing or 0: no pill.
  listeners?: number;
};

// One post, Instagram-style: who picked it (and the groups you share with
// them), the album cover (double-tap it to like; a "0:30 PREVIEW" pill and
// the play button sit on it), the song, a row of actions (like, comments,
// and "Open in Spotify"), who liked it, the caption after the person's name,
// and on the Feed the latest comments. The cover is kept smaller than the
// screen, so the next post peeks in below. Posts are separated by a thin
// divider. Like Spotify, each is tinted with a dark, gentle version of the
// cover's main colour, fading into the background (or just the background,
// if the colour is unknown, grey, or would make the text hard to read).
export function PostCard({ post, first = false }: { post: Post; first?: boolean }) {
  let content = <PostBody post={post} first={first} />;
  if (post.viewer && post.likes) {
    content = (
      <PostLikes
        pickId={post.id}
        author={post.authorName}
        likers={post.likes.likers}
        you={post.viewer}
        canLike={!post.isYou}
      >
        {content}
      </PostLikes>
    );
  }
  if (post.viewer && post.comments) {
    content = (
      <PostComments
        pickId={post.id}
        author={post.authorName}
        comments={post.comments.list}
        you={post.viewer}
        isYourPick={post.isYou}
        now={post.comments.now}
      >
        {content}
      </PostComments>
    );
  }
  const tint = postTint(post.albumColour);
  return (
    <article
      aria-label={`${post.authorName}’s pick`}
      data-post={post.id}
      data-tint={tint ?? undefined}
      className="relative isolate overflow-hidden rounded-t-[18px] border-b border-divider"
      style={
        tint
          ? { backgroundImage: `linear-gradient(180deg, ${tint} 0%, ${tint}cc 40%, transparent 85%)` }
          : undefined
      }
    >
      {content}
    </article>
  );
}

function PostBody({ post, first }: { post: Post; first: boolean }) {
  const groups = post.isYou ? [] : (post.groups ?? []);
  return (
    <>
      <header className="px-3.5 pt-3 pb-2.5">
        <Link
          href={`/people/${post.authorId}`}
          className="flex w-fit max-w-full items-center gap-2.5 rounded-2xl pr-2 hover:text-lilac-hover"
        >
          <Avatar name={post.authorName} photo={post.authorPhoto} size="sm" />
          {/* The name, then any group tags beside it (wrapping below if they don't fit). */}
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="min-w-0 truncate text-[0.9375rem] font-semibold">{post.authorName}</span>
            <StreakFlame weeks={post.streak} />
            <ListenPill listeners={post.listeners} />
            {post.isYou && (
              <span className="shrink-0 rounded-full bg-lilac-tint px-2 py-0.5 text-[11px] font-medium text-lilac-tint-text">
                You
              </span>
            )}
            {groups.length > 0 && <GroupTags groups={groups} />}
          </span>
        </Link>
      </header>

      <LikeableCover>
        <Cover post={post} first={first} />
      </LikeableCover>

      <div className="px-3.5 pt-2.5 pb-3.5">
        <div className="text-center">
          <h2 className="text-[17px] leading-snug font-semibold text-balance break-words">
            {post.trackName}
            {post.explicit && <ExplicitBadge className="ml-1.5 -translate-y-px align-middle" />}
          </h2>
          <p className="text-sm text-balance text-text-muted">{post.artistName}</p>
          <SongCountsLine counts={post.songCounts} />
        </div>

        <div className="mt-1.5 -ml-2 flex items-center">
          <LikeButton />
          <CommentButton />
          <SpotifyPill href={post.spotifyUrl} song={`${post.trackName} by ${post.artistName}`} />
        </div>

        <LikedBy />

        {post.caption && (
          // The caption is the post's own words: white and a little larger,
          // so it stands apart from the comments under it (smaller, quieter).
          <p data-caption className="mt-1.5 text-[0.9375rem] leading-snug break-words text-text">
            <span className="font-semibold">{post.authorName}</span> <span>{post.caption}</span>
          </p>
        )}

        <CommentsPreview />
      </div>
    </>
  );
}

// The album cover, smaller than the card and centred, with its colours
// glowing softly behind it, and the preview's play button in its corner.
function Cover({ post, first }: { post: Post; first: boolean }) {
  const sizes = "(max-width: 448px) calc(68vw - 1.5rem), 280px";
  return (
    <div className="relative mx-auto w-[68%]">
      {post.albumArtUrl ? (
        <>
          {/* The glow: the same picture, blurred (the browser fetches it once). */}
          <Image
            src={post.albumArtUrl}
            alt=""
            aria-hidden="true"
            width={640}
            height={640}
            sizes={sizes}
            // The top post's glow can count as the page's main picture, so
            // load it straight away, like its cover.
            loading={first ? "eager" : undefined}
            className="pointer-events-none absolute inset-0 -z-10 size-full scale-110 object-cover opacity-55 blur-2xl saturate-150"
          />
          <Image
            src={post.albumArtUrl}
            alt={`Album cover for ${post.albumName}`}
            width={640}
            height={640}
            sizes={sizes}
            preload={first}
            className="aspect-square w-full rounded-[16px] bg-surface-raised object-cover shadow-lg shadow-black/40"
          />
        </>
      ) : (
        <div className="aspect-square w-full rounded-[16px] bg-surface-raised" />
      )}
      {post.previewSources && post.previewSources.length > 0 && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-semibold tracking-[1px] text-text backdrop-blur-sm"
        >
          0:30 PREVIEW
        </span>
      )}
      {post.previewSources && post.previewSources.length > 0 && (
        <PreviewButton
          sources={post.previewSources}
          song={`${post.trackName} by ${post.artistName}`}
          pickId={post.id}
          className="absolute right-2.5 bottom-2.5"
        />
      )}
    </div>
  );
}

// "4 listens": how many different people have played the post's preview,
// a small, quiet pill after the streak flame (neutral, as lilac, rose and
// jade have their own jobs). Nothing below 1.
function ListenPill({ listeners }: { listeners: number | undefined }) {
  const label = listenPillLabel(listeners);
  if (!label) return null;
  return (
    <span
      data-listens={listeners}
      className="shrink-0 rounded-full border border-line-strong bg-surface-raised px-2 py-0.5 text-[11px] font-medium text-text-muted tabular-nums"
    >
      {label}
    </span>
  );
}

// "3 picked this week · 5 people before": how many people on Radia picked
// the same song, small and muted under the artist, with a little icon of two
// people. Nothing when there are no counts.
function SongCountsLine({ counts }: { counts: Post["songCounts"] }) {
  const text = counts ? songCountLine(counts, { latestWeek: counts.latestWeek }) : null;
  if (!text) return null;
  return (
    <p data-song-counts className="mt-0.5 flex items-center justify-center gap-1 text-xs text-text-muted">
      <svg
        viewBox="0 0 16 16"
        aria-hidden="true"
        className="size-3.5 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      >
        <circle cx="6" cy="5.5" r="2.25" />
        <path d="M1.75 13.25c.6-2.3 2.2-3.5 4.25-3.5s3.65 1.2 4.25 3.5" />
        <path d="M10.5 3.5a2.25 2.25 0 0 1 0 4.25M12 9.9c1.2.5 2 1.6 2.25 3.35" />
      </svg>
      <span>{text}</span>
    </p>
  );
}

// A small secondary "Open in Spotify" pill, with Spotify's logo.
function SpotifyPill({ href, song }: { href: string; song: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-action="spotify"
      className="ml-auto inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-line-strong pr-3 pl-1.5 text-[0.8125rem] font-medium text-text transition hover:border-focus hover:bg-surface-raised active:scale-95"
    >
      <SpotifyLogo className="size-5" />
      Open in Spotify
      <span className="sr-only">: {song}</span>
    </a>
  );
}

function SpotifyLogo({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <circle cx="12" cy="12" r="12" fill="#1ed760" />
      <g fill="none" stroke="#000" strokeLinecap="round">
        <path d="M5.6 9.3c4-1.2 9-.8 12.8 1.4" strokeWidth="2.2" />
        <path d="M6.4 12.6c3.4-.9 7.6-.6 10.6 1.2" strokeWidth="1.9" />
        <path d="M7.3 15.8c2.8-.7 6-.5 8.6 1" strokeWidth="1.6" />
      </g>
    </svg>
  );
}
