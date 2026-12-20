-- GIF comments (Lewis, 21 December 2026): a comment or reply, on a post or a
-- Midweek Mix answer, may carry one GIPHY GIF, with words or on its own.
-- Radia keeps only which GIF it was (its GIPHY ID, title and size), never a
-- copy. Who sees and who may post or delete is unchanged: a GIF comment is a
-- comment.

-- ---------------------------------------------------------------------------
-- Comments on posts
-- ---------------------------------------------------------------------------

alter table public.comments
  add column gif_id text,
  add column gif_title text,
  add column gif_width integer,
  add column gif_height integer;

-- Words, a GIF, or both: words-only comments still need a non-space
-- character, and words keep their 500-character limit.
alter table public.comments drop constraint comments_body_length;
alter table public.comments
  add constraint comments_body_length
    check (char_length(body) <= 500 and (body ~ '\S' or gif_id is not null)),
  add constraint comments_gif_valid
    check (
      (gif_id is null and gif_title is null and gif_width is null and gif_height is null)
      or (
        gif_id is not null and gif_width is not null and gif_height is not null
        and gif_id ~ '^[A-Za-z0-9]{1,64}$'
        and gif_width between 1 and 4000
        and gif_height between 1 and 4000
        and (gif_title is null or char_length(gif_title) <= 200)
      )
    );

comment on column public.comments.gif_id is
  'The GIPHY ID of the comment''s GIF (letters and digits only), or null. Radia keeps no copy: the GIF loads from GIPHY.';
comment on column public.comments.gif_title is 'The GIF''s GIPHY title (its description for screen readers), at most 200 characters, or null.';
comment on column public.comments.gif_width is 'The GIF''s width in pixels (1-4000), so it takes its space before it loads. Null without a GIF.';
comment on column public.comments.gif_height is 'The GIF''s height in pixels (1-4000). Null without a GIF.';

-- Signed-in people already insert any column of comments (the rules decide
-- which rows), so the new columns need no grant.

-- ---------------------------------------------------------------------------
-- Comments on Midweek Mix answers
-- ---------------------------------------------------------------------------

alter table public.mix_comments
  add column gif_id text,
  add column gif_title text,
  add column gif_width integer,
  add column gif_height integer;

alter table public.mix_comments drop constraint mix_comments_body_length;
alter table public.mix_comments
  add constraint mix_comments_body_length
    check (char_length(body) <= 500 and (body ~ '\S' or gif_id is not null)),
  add constraint mix_comments_gif_valid
    check (
      (gif_id is null and gif_title is null and gif_width is null and gif_height is null)
      or (
        gif_id is not null and gif_width is not null and gif_height is not null
        and gif_id ~ '^[A-Za-z0-9]{1,64}$'
        and gif_width between 1 and 4000
        and gif_height between 1 and 4000
        and (gif_title is null or char_length(gif_title) <= 200)
      )
    );

comment on column public.mix_comments.gif_id is
  'The GIPHY ID of the comment''s GIF (letters and digits only), or null. Radia keeps no copy: the GIF loads from GIPHY.';
comment on column public.mix_comments.gif_title is 'The GIF''s GIPHY title (its description for screen readers), at most 200 characters, or null.';
comment on column public.mix_comments.gif_width is 'The GIF''s width in pixels (1-4000). Null without a GIF.';
comment on column public.mix_comments.gif_height is 'The GIF''s height in pixels (1-4000). Null without a GIF.';

-- Inserts into mix_comments name only the columns people fill in.
grant insert (gif_id, gif_title, gif_width, gif_height) on public.mix_comments to authenticated;

-- ---------------------------------------------------------------------------
-- The admin centre: GIF comments, counts only
-- ---------------------------------------------------------------------------

-- GIF comments and replies per Brisbane day, Feed and Midweek Mix together.
-- With no start date, from the first GIF comment's day (at most 999 days
-- back, to fit the Data API's 1 000-row answers).
create function public.admin_gif_comment_counts(p_from date, p_to date)
returns table (day date, gif_comments integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  first_day date := p_from;
begin
  perform private.require_admin();
  if p_to is null then
    raise exception 'An end date is needed' using errcode = '22023';
  end if;
  if first_day is null then
    select greatest(coalesce(least(min(gifs.created_at at time zone 'Australia/Brisbane')::date, p_to), p_to), p_to - 999)
      into first_day
      from (
        select comments.created_at from public.comments where comments.gif_id is not null
        union all
        select mix_comments.created_at from public.mix_comments where mix_comments.gif_id is not null
      ) as gifs;
  end if;
  if p_to < first_day or p_to - first_day > 3660 then
    raise exception 'The range must run forwards, over at most 3660 days' using errcode = '22023';
  end if;

  return query
    with
      gifs as (
        select comments.created_at from public.comments
          where comments.gif_id is not null
            and comments.created_at >= (first_day::timestamp at time zone 'Australia/Brisbane')
            and comments.created_at < ((p_to + 1)::timestamp at time zone 'Australia/Brisbane')
        union all
        select mix_comments.created_at from public.mix_comments
          where mix_comments.gif_id is not null
            and mix_comments.created_at >= (first_day::timestamp at time zone 'Australia/Brisbane')
            and mix_comments.created_at < ((p_to + 1)::timestamp at time zone 'Australia/Brisbane')
      ),
      per_day as (
        select (gifs.created_at at time zone 'Australia/Brisbane')::date as day, count(*)::integer as n
          from gifs
          group by 1
      )
    select dates.day::date, coalesce(per_day.n, 0)
      from generate_series(first_day, p_to, interval '1 day') as dates (day)
      left join per_day on per_day.day = dates.day::date
      order by dates.day;
end;
$$;

comment on function public.admin_gif_comment_counts(date, date) is
  'Admins only: GIF comments and replies per Brisbane day (Feed and Midweek Mix together), counts only.';
revoke all on function public.admin_gif_comment_counts(date, date) from public, anon;
grant execute on function public.admin_gif_comment_counts(date, date) to authenticated;

-- Every GIF comment and reply, all time.
create function public.admin_gif_comment_total()
returns table (gif_comments integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return query
    select ((select count(*) from public.comments where comments.gif_id is not null)
          + (select count(*) from public.mix_comments where mix_comments.gif_id is not null))::integer;
end;
$$;

comment on function public.admin_gif_comment_total() is 'Admins only: every GIF comment and reply, Feed and Midweek Mix together, all time, as a count.';
revoke all on function public.admin_gif_comment_total() from public, anon;
grant execute on function public.admin_gif_comment_total() to authenticated;
