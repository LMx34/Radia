-- Radia, Stage 4: 30-second song previews.
--
-- Spotify no longer gives out previews, so when a pick is saved the app
-- looks the song up on Apple's iTunes Search API (matching the title, artist
-- and length) and keeps the address of Apple's 30-second preview here. Picks
-- without a match simply have no preview.
--
-- Only Apple's preview server is allowed, so a post can't be made to play
-- audio from anywhere else. The existing rules already let people change
-- only their own pick, and only before its reveal.

alter table public.picks
  add column preview_url text
    constraint picks_preview_url_from_apple
    check (
      preview_url is null
      or (char_length(preview_url) <= 1000 and preview_url ~ '^https://audio-ssl\.itunes\.apple\.com/')
    );

comment on column public.picks.preview_url is
  'A 30-second preview from Apple (iTunes), found by matching the song. Empty if none was found.';

notify pgrst, 'reload schema';
