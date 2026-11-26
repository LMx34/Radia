import Image from "next/image";
import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { GroupTags } from "@/components/group-tag";
import { PreviewButton } from "@/components/preview-button";
import type { GroupSummary } from "@/lib/groups";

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
  // On the Feed: how many comments, shown as a link to the post's page.
  commentCount?: number;
};

// One post on the Feed: who picked it (and the groups you share with them),
// the album cover, the song, the caption and a button to play it on Spotify.
export function PostCard({ post, first = false }: { post: Post; first?: boolean }) {
  const groups = post.isYou ? [] : (post.groups ?? []);
  return (
    <article
      aria-label={`${post.authorName}’s pick`}
      className="overflow-hidden rounded-3xl border border-lilac/15 bg-plum/80 shadow-xl shadow-black/30"
    >
      <header className="px-4 py-3">
        <Link
          href={`/people/${post.authorId}`}
          className="flex w-fit max-w-full items-center gap-3 rounded-2xl pr-2 hover:text-lilac-soft"
        >
          <Avatar name={post.authorName} photo={post.authorPhoto} size={groups.length ? "md" : "sm"} />
          <span className="min-w-0">
            <span className="flex items-center gap-2">
              <span className="min-w-0 truncate font-semibold">{post.authorName}</span>
              {post.isYou && (
                <span className="shrink-0 rounded-full bg-lilac/15 px-2 py-0.5 text-xs font-semibold text-lilac">
                  You
                </span>
              )}
            </span>
            {groups.length > 0 && (
              <span className="mt-1 block">
                <GroupTags groups={groups} />
              </span>
            )}
          </span>
        </Link>
      </header>

      <div className="relative">
        {post.albumArtUrl ? (
          <Image
            src={post.albumArtUrl}
            alt={`Album cover for ${post.albumName}`}
            width={640}
            height={640}
            sizes="(max-width: 448px) calc(100vw - 2rem), 416px"
            preload={first}
            className="aspect-square w-full bg-grape object-cover"
          />
        ) : (
          <div className="aspect-square w-full bg-grape" />
        )}
        {post.previewUrl && (
          <PreviewButton
            src={post.previewUrl}
            song={`${post.trackName} by ${post.artistName}`}
            className="absolute right-3 bottom-3"
          />
        )}
      </div>

      <div className="p-4">
        <h2 className="text-lg leading-snug font-semibold">{post.trackName}</h2>
        <p className="text-mist">{post.artistName}</p>
        {post.caption && <p className="mt-3 break-words text-lilac-soft">“{post.caption}”</p>}
        {post.commentCount !== undefined && (
          <Link
            href={`/posts/${post.id}#comments`}
            className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-mist hover:text-lilac-soft"
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="size-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12z" />
            </svg>
            {post.commentCount === 0
              ? "Be the first to comment"
              : post.commentCount === 1
                ? "1 comment"
                : `${post.commentCount} comments`}
          </Link>
        )}
        <a
          href={post.spotifyUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 flex items-center justify-center gap-2 rounded-full bg-lilac py-2.5 font-semibold text-night transition hover:bg-lilac-soft"
        >
          Open in Spotify
          <span className="sr-only">: {post.trackName}</span>
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            className="size-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M7 17L17 7M9 7h8v8" />
          </svg>
        </a>
      </div>
    </article>
  );
}
