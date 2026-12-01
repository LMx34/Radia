-- Album-colour tints on the Feed, like Spotify's. Each pick stores its album
-- cover's main colour, worked out by the app's server once, when the pick is
-- saved (and by `npm run colours:backfill` for older picks). The Feed tints
-- the post with a dark, gentle version of it. Empty when the colour couldn't
-- be worked out: the post then has the normal background.
--
-- Nothing else changes: the column follows the picks table's existing rules
-- (you only see the picks you're allowed to see, and only change your own
-- before its reveal).

alter table public.picks
  add column album_colour text
    constraint picks_album_colour_hex
    check (album_colour is null or album_colour ~ '^#[0-9a-f]{6}$');

comment on column public.picks.album_colour is
  'The album cover''s main colour as #rrggbb (lower case), worked out when the pick is saved. The Feed tints the post with a dark version of it.';
