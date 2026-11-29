import Image from "next/image";
import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { GroupTags } from "@/components/group-tag";
import { LikeButton, LikeableCover, LikedBy, PostLikes, type Liker } from "@/components/post-likes";
import { PreviewButton } from "@/components/preview-button";
import type { GroupSummary } from "@/lib/groups";

// One of the latest comments on a post, shown under it on the Feed.
export type CommentPreview = { id: string; authorName: string; body: string };

export type Post = {
  id: string;
  authorId: string;
  authorName: string;
  authorPhoto: string | null;
  isYou: boolean;
  // The groups you share with the person who picked it, shown as coloured tags.
  groups?: GroupSummary[];
  trackName: string;
  artistName: string;
  albumName: string;
  albumArtUrl: string | null;
  spotifyUrl: string;
  previewUrl?: string | null; // a 30-second preview from Apple, if one was found
  caption: string | null;
  // On the Feed: how many comments there are, and the latest two (oldest
  // first), shown under the caption.
  comments?: { count: number; latest: CommentPreview[] };
  // Who liked it (newest first; the database only shows the ones you're
  // allowed to see), and you, the viewer.
  likes?: { likers: Liker[]; you: Liker };
};

// One post, Instagram-style: who picked it (and the groups you share with
// them), the album cover (double-tap it to like), the song, a row of actions
// (like, comments, and "Open in Spotify"), who liked it, the caption after
// the person's name, and on the Feed the latest comments. The cover is kept
// smaller than the screen, so the next post peeks in below.
export function PostCard({ post, first = false }: { post: Post; first?: boolean }) {
  const body = <PostBody post={post} first={first} />;
  return (
    <article
      aria-label={`${post.authorName}’s pick`}
      className="relative isolate overflow-hidden rounded-3xl border border-lilac/10 bg-plum/80"
    >
      {post.likes ? (
        <PostLikes
          pickId={post.id}
          author={post.authorName}
          likers={post.likes.likers}
          you={post.likes.you}
          canLike={!post.isYou}
        >
          {body}
        </PostLikes>
      ) : (
        body
      )}
    </article>
  );
}

function PostBody({ post, first }: { post: Post; first: boolean }) {
  const groups = post.isYou ? [] : (post.groups ?? []);
  const commentsHref = `/posts/${post.id}#comments`;
  return (
    <>
      <header className="px-3.5 pt-3 pb-2.5">
        <Link
          href={`/people/${post.authorId}`}
          className="flex w-fit max-w-full items-center gap-2.5 rounded-2xl pr-2 hover:text-lilac-soft"
        >
          <Avatar name={post.authorName} photo={post.authorPhoto} size="sm" />
          {/* The name, then any group tags beside it (wrapping below if they don't fit). */}
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="min-w-0 truncate text-[0.9375rem] font-semibold">{post.authorName}</span>
            {post.isYou && (
              <span className="shrink-0 rounded-full bg-lilac/15 px-2 py-0.5 text-[0.6875rem] font-semibold text-lilac">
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
          <h2 className="leading-snug font-semibold text-balance break-words">{post.trackName}</h2>
          <p className="text-sm text-balance text-mist">{post.artistName}</p>
        </div>

        <div className="mt-1.5 -ml-2 flex items-center">
          <LikeButton />
          <Link
            href={commentsHref}
            aria-label={`Comments on ${post.authorName}’s pick`}
            data-action="comments"
            className="grid size-10 place-items-center rounded-full text-white transition hover:text-lilac-soft active:scale-90"
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="size-6"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12z" />
            </svg>
          </Link>
          <SpotifyPill href={post.spotifyUrl} song={`${post.trackName} by ${post.artistName}`} />
        </div>

        <LikedBy />

        {post.caption && (
          <p data-caption className="mt-1 text-sm break-words">
            <span className="font-semibold">{post.authorName}</span>{" "}
            <span className="text-lilac-soft">{post.caption}</span>
          </p>
        )}

        {post.comments && (
          <CommentsPreview href={commentsHref} count={post.comments.count} latest={post.comments.latest} />
        )}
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
            className="aspect-square w-full rounded-2xl bg-grape object-cover shadow-lg shadow-black/40"
          />
        </>
      ) : (
        <div className="aspect-square w-full rounded-2xl bg-grape" />
      )}
      {post.previewUrl && (
        <PreviewButton
          src={post.previewUrl}
          song={`${post.trackName} by ${post.artistName}`}
          className="absolute right-2.5 bottom-2.5"
        />
      )}
    </div>
  );
}

// A small "Open in Spotify" pill, with Spotify's logo.
function SpotifyPill({ href, song }: { href: string; song: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-action="spotify"
      className="ml-auto inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-white/8 pr-3 pl-1.5 text-[0.8125rem] font-semibold text-white ring-1 ring-white/15 transition hover:bg-white/15 active:scale-95"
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

// Under the caption on the Feed: the latest comments (each cut off after
// two lines), then "View all N comments" if there are more, or a quiet
// "Add a comment…" if there are none. Tapping it opens the comments.
function CommentsPreview({
  href,
  count,
  latest,
}: {
  href: string;
  count: number;
  latest: CommentPreview[];
}) {
  return (
    <Link href={href} data-comments-preview className="mt-1.5 block space-y-0.5 text-sm">
      {latest.map((comment) => (
        <p key={comment.id} className="line-clamp-2 break-words text-lilac-soft">
          <span className="font-semibold text-white">{comment.authorName}</span>{" "}
          {comment.body.replace(/\s+/g, " ")}
        </p>
      ))}
      {count > latest.length && (
        <p className="text-mist">{count === 1 ? "View 1 comment" : `View all ${count} comments`}</p>
      )}
      {count === 0 && <p className="text-mist/75">Add a comment…</p>}
    </Link>
  );
}
