-- Midweek Mix: one prompt a week for everyone, answered with one song and an
-- optional caption (the plan is docs/specs/midweek-mix.md). This is the data
-- and its privacy rules; nothing in the app uses it yet.
--
-- The most important rule is "answer to see": while a prompt is open, you can
-- read your people's answers only once you've answered that prompt yourself.
-- After it closes, you can read them either way. Strangers never can.
--
-- Everything is kept for good, so past mixes can be shown later: nobody using
-- the app can delete anything here, and a prompt that has answers can't be
-- deleted at all.


-- ===========================================================================
-- Prompts. Added by hand in Supabase's Table Editor: only the date (a Tuesday)
-- and the text. The times are worked out from the date.
-- ===========================================================================

create table public.mix_prompts (
  id uuid primary key default gen_random_uuid(),
  opens_on date not null
    constraint mix_prompts_opens_on_is_a_tuesday
    check (isfinite(opens_on) and extract(isodow from opens_on) = 2),
  prompt text not null
    constraint mix_prompts_prompt_length
    check (char_length(prompt) <= 200 and prompt ~ '\S'),
  -- Always filled in by the trigger below. They aren't "not null" because the
  -- Table Editor would then ask for them, so a check does that job instead.
  opens_at timestamptz,
  closes_at timestamptz,
  created_at timestamptz not null default now(),
  constraint mix_prompts_one_per_date unique (opens_on),
  constraint mix_prompts_closes_after_it_opens
    check (opens_at is not null and closes_at is not null and closes_at > opens_at)
);

comment on table public.mix_prompts is
  'Midweek Mix prompts, one per week. To add one, fill in only opens_on (a Tuesday) and prompt. Hidden from everyone until opens_at.';
comment on column public.mix_prompts.opens_on is
  'The Tuesday it opens, Brisbane time.';
comment on column public.mix_prompts.opens_at is
  'Leave empty: worked out from opens_on (Tuesday 00:00:00, Brisbane time).';
comment on column public.mix_prompts.closes_at is
  'Leave empty: worked out from opens_on (Thursday 23:59:59, Brisbane time). Answers are refused from this moment.';

-- The current mix is the opened prompt with the latest opens_at.
create index mix_prompts_opens_at_idx on public.mix_prompts (opens_at);

-- Works out any time left empty, and both times again when the date is
-- corrected. Times given directly are kept: the test-prompt script
-- (scripts/setup/mix-test-prompt.mjs) and test:db need short ones.
create function private.fill_mix_prompt_times()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.opens_on is distinct from old.opens_on then
    if new.opens_at is not distinct from old.opens_at then
      new.opens_at := null;
    end if;
    if new.closes_at is not distinct from old.closes_at then
      new.closes_at := null;
    end if;
  end if;

  new.opens_at := coalesce(
    new.opens_at,
    (new.opens_on + time '00:00:00') at time zone 'Australia/Brisbane'
  );
  new.closes_at := coalesce(
    new.closes_at,
    (new.opens_on + 2 + time '23:59:59') at time zone 'Australia/Brisbane'
  );
  return new;
end;
$$;

create trigger mix_prompts_fill_times
  before insert or update on public.mix_prompts
  for each row execute function private.fill_mix_prompt_times();


-- ===========================================================================
-- Answers: one song per person per prompt. The song columns and their limits
-- are the same as on picks.
-- ===========================================================================

create table public.mix_answers (
  id uuid primary key default gen_random_uuid(),
  -- "restrict": a prompt with answers can't be deleted, even by hand.
  prompt_id uuid not null references public.mix_prompts (id) on delete restrict,
  user_id uuid not null default auth.uid()
    references public.profiles (id) on delete cascade,
  spotify_track_id text not null
    constraint mix_answers_spotify_track_id_format
    check (spotify_track_id ~ '^[0-9A-Za-z]{1,64}$'),
  track_name text not null
    constraint mix_answers_track_name_length
    check (char_length(track_name) between 1 and 500),
  artist_name text not null
    constraint mix_answers_artist_name_length
    check (char_length(artist_name) between 1 and 1000),
  album_name text not null
    constraint mix_answers_album_name_length
    check (char_length(album_name) <= 500),
  album_art_url text
    constraint mix_answers_album_art_url_from_spotify
    check (
      char_length(album_art_url) <= 1000
      and album_art_url ~ '^https://([a-z0-9-]+\.)*(scdn\.co|spotifycdn\.com)/'
    ),
  spotify_url text not null
    constraint mix_answers_spotify_url_from_spotify
    check (spotify_url ~ '^https://open\.spotify\.com/track/[0-9A-Za-z]{1,64}$'),
  preview_url text
    constraint mix_answers_preview_url_from_apple
    check (
      preview_url is null
      or (char_length(preview_url) <= 1000 and preview_url ~ '^https://audio-ssl\.itunes\.apple\.com/')
    ),
  album_colour text
    constraint mix_answers_album_colour_hex
    check (album_colour is null or album_colour ~ '^#[0-9a-f]{6}$'),
  music jsonb
    constraint mix_answers_music_versioned_object
    check (
      music is null
      or (
        jsonb_typeof(music) = 'object'
        and music ? 'v'
        and octet_length(music::text) <= 8192
      )
    ),
  caption text
    constraint mix_answers_caption_length
    check (char_length(caption) <= 150),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mix_answers_one_per_person_per_prompt unique (prompt_id, user_id)
);

comment on table public.mix_answers is
  'One song per person per Midweek Mix prompt. While the prompt is open, only people who have answered it can read their connections'' answers.';
comment on column public.mix_answers.music is
  'The song''s details as versioned JSON, as in picks.music (see SongDetails in src/lib/music/schema.ts).';

-- Used for "have I answered?", and when someone's account is deleted.
create index mix_answers_user_id_idx on public.mix_answers (user_id);

-- The song is final. Signed-in people can change only the caption (see the
-- grants below). This goes further: not even the app's server can swap the
-- song, or move an answer to another prompt or person. Maintenance scripts can
-- still fill in the other song details, as they do for picks.
create function private.keep_mix_answer_song()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.spotify_track_id is distinct from old.spotify_track_id
    or new.prompt_id is distinct from old.prompt_id
    or new.user_id is distinct from old.user_id
  then
    raise exception 'A Midweek Mix answer''s song, prompt and person can''t be changed.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger mix_answers_keep_song
  before update on public.mix_answers
  for each row execute function private.keep_mix_answer_song();

create trigger mix_answers_set_updated_at
  before update on public.mix_answers
  for each row execute function public.set_updated_at();


-- ===========================================================================
-- Comments on answers, and which answers each person has viewed.
-- ===========================================================================

create table public.mix_comments (
  id uuid primary key default gen_random_uuid(),
  answer_id uuid not null references public.mix_answers (id) on delete cascade,
  user_id uuid not null default auth.uid()
    references public.profiles (id) on delete cascade,
  body text not null
    constraint mix_comments_body_length
    check (char_length(body) <= 500 and body ~ '\S'),
  created_at timestamptz not null default now()
);

comment on table public.mix_comments is
  'Comments on Midweek Mix answers. Readable if you can read the answer and are connected to the commenter.';

-- An answer's comments are shown oldest first.
create index mix_comments_answer_id_created_at_idx on public.mix_comments (answer_id, created_at);
-- Used when someone's account (and so their comments) is deleted.
create index mix_comments_user_id_idx on public.mix_comments (user_id);

create table public.mix_views (
  user_id uuid not null default auth.uid()
    references public.profiles (id) on delete cascade,
  answer_id uuid not null references public.mix_answers (id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (user_id, answer_id)
);

comment on table public.mix_views is
  'Which Midweek Mix answers each person has viewed, and when they first did. Readable only by that person.';

-- Used when an answer is deleted along with its owner's account.
create index mix_views_answer_id_idx on public.mix_views (answer_id);


-- ===========================================================================
-- Who can see and do what
-- ===========================================================================

-- The prompts whose answers the signed-in person may read: every closed one,
-- and any open one they've answered. It runs with the database's own rights,
-- so the rule on mix_answers can look at mix_answers without going round in
-- circles. Being connected to whoever answered is checked separately.
create function private.my_mix_prompt_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select mix_prompts.id
  from public.mix_prompts
  where mix_prompts.closes_at <= now()
  union
  select mix_answers.prompt_id
  from public.mix_answers
  where mix_answers.user_id = (select auth.uid())
$$;

revoke all on function private.fill_mix_prompt_times() from public;
revoke all on function private.keep_mix_answer_song() from public;
revoke all on function private.my_mix_prompt_ids() from public;
-- The privacy rules run as the signed-in person, so they need this one.
grant execute on function private.my_mix_prompt_ids() to authenticated;

alter table public.mix_prompts enable row level security;
alter table public.mix_answers enable row level security;
alter table public.mix_comments enable row level security;
alter table public.mix_views enable row level security;

create policy "See prompts once they've opened"
  on public.mix_prompts for select
  to authenticated
  using (opens_at <= now());

create policy "See your own answers, and your people's once you may"
  on public.mix_answers for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or (
      user_id in (select private.my_people())
      and prompt_id in (select private.my_mix_prompt_ids())
    )
  );

create policy "Answer as yourself, while the prompt is open"
  on public.mix_answers for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.mix_prompts
      where mix_prompts.id = mix_answers.prompt_id
        and mix_prompts.opens_at <= now()
        and mix_prompts.closes_at > now()
    )
  );

-- Only the caption: see the grants below.
create policy "Edit the caption of your own answer"
  on public.mix_answers for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- The rules below look the answer up with the signed-in person's own rights,
-- so "the answer exists" means "they can read it".
create policy "See your people's comments on answers you can see"
  on public.mix_comments for select
  to authenticated
  using (
    user_id in (select private.my_people())
    and exists (select 1 from public.mix_answers where mix_answers.id = mix_comments.answer_id)
  );

create policy "Comment as yourself, on answers you can see"
  on public.mix_comments for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.mix_answers where mix_answers.id = mix_comments.answer_id)
  );

create policy "See only your own views"
  on public.mix_views for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "Record your own views, of answers you can see"
  on public.mix_views for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.mix_answers where mix_answers.id = mix_views.answer_id)
  );

-- Logged-out visitors get nothing. Signed-in people go through the rules
-- above, can fill in only the columns named here (never the times), and can't
-- delete anything.
revoke all on table public.mix_prompts, public.mix_answers, public.mix_comments, public.mix_views
  from anon, authenticated;
grant select on table public.mix_prompts, public.mix_answers, public.mix_comments, public.mix_views
  to authenticated;
grant insert (
  prompt_id, user_id, spotify_track_id, track_name, artist_name, album_name, album_art_url,
  spotify_url, preview_url, album_colour, music, caption
) on table public.mix_answers to authenticated;
grant update (caption) on table public.mix_answers to authenticated;
grant insert (answer_id, user_id, body) on table public.mix_comments to authenticated;
grant insert (answer_id, user_id) on table public.mix_views to authenticated;
grant all on table public.mix_prompts, public.mix_answers, public.mix_comments, public.mix_views
  to service_role;


-- ===========================================================================
-- Who has answered: names and photos, never songs.
-- ===========================================================================

-- People who haven't answered yet can't read any answers, but the app shows
-- them who has answered. This runs with the database's own rights
-- ("security definer") so it can look, and returns only who each person is:
-- never the song, the caption or the time. It covers only the caller's
-- connections, never the caller, and no prompt that hasn't opened.
--
--   p_prompt_id  the prompt to ask about

create function public.mix_answerers(p_prompt_id uuid)
returns table (person_id uuid, person_name text, person_photo text)
language sql
stable
security definer
set search_path = ''
as $$
  select
    profiles.id,
    profiles.display_name,
    profiles.avatar_url
  from public.mix_answers
  join public.mix_prompts on mix_prompts.id = mix_answers.prompt_id
  join public.profiles on profiles.id = mix_answers.user_id
  where mix_answers.prompt_id = mix_answerers.p_prompt_id
    and mix_prompts.opens_at <= now()
    and mix_answers.user_id in (select private.my_people())
    and mix_answers.user_id <> (select auth.uid())
  order by mix_answers.created_at, mix_answers.id;
$$;

comment on function public.mix_answerers(uuid) is
  'The caller''s connections who have answered a Midweek Mix prompt, earliest first: ID, name and photo only, never the song. Nothing for a prompt that hasn''t opened.';

revoke execute on function public.mix_answerers(uuid) from public, anon;
grant execute on function public.mix_answerers(uuid) to authenticated;


-- Let the Data API see the new tables straight away.
notify pgrst, 'reload schema';
