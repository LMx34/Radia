-- A pick's song details as one versioned JSON object (picks.music): the
-- song, its artists and cover, its Spotify, Apple Music and Deezer links, and
-- its previews (Apple's address and/or Deezer's track ID).
--
-- The app reads and writes it through SongDetails (src/lib/music/schema.ts),
-- which checks every field and upgrades older versions. The database only
-- makes sure it's an object with a version (`v`) and a sensible size.
--
-- The older song columns (track_name, artist_name, preview_url…) stay and are
-- still written alongside it, so code that reads them keeps working. A later
-- change can drop them.
--
-- It's a column on picks, so the picks rules already cover it: before the
-- reveal only the picker reads it, afterwards only their connections do, and
-- strangers never do.

alter table public.picks
  add column music jsonb
    constraint picks_music_versioned_object
    check (
      music is null
      or (
        jsonb_typeof(music) = 'object'
        and music ? 'v'
        and octet_length(music::text) <= 8192
      )
    );

comment on column public.picks.music is
  'The song''s details as versioned JSON (see SongDetails in src/lib/music/schema.ts). Null for picks saved before it existed.';
