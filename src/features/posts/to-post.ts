import type { Post } from "@/features/posts/card";
import type { Liker } from "@/features/posts/likes";
import { toAuthor, toPerson } from "@/features/reactions/rows";
import type { PostRow } from "@/lib/db";
import { isExplicitPick, previewSourcesForPick } from "@/lib/music/schema";

// A pick from the database as the post card shows it, for the Feed and a
// post's own page. Each adds what else it shows (streaks, groups, comments…).
export function toPost(row: PostRow, viewer: Liker) {
  const author = toAuthor(row.author);
  return {
    id: row.id,
    authorId: row.user_id,
    authorName: author.name,
    authorPhoto: author.photo,
    isYou: row.user_id === viewer.id,
    trackName: row.track_name,
    explicit: isExplicitPick(row),
    artistName: row.artist_name,
    albumName: row.album_name,
    albumArtUrl: row.album_art_url,
    albumColour: row.album_colour,
    spotifyUrl: row.spotify_url,
    previewSources: previewSourcesForPick(row),
    caption: row.caption,
    viewer,
    likes: { likers: row.likes.map((like) => toPerson(like.user_id, like.liker)) },
  } satisfies Post;
}
