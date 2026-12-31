-- Feedback: the "Leave feedback" survey, and the admin centre's Feedback page.
--
-- - feedback: one row per survey sent. Ratings and text are all optional, but
--   at least one is answered. Nobody reads or writes it through the API, the
--   sender included: everything goes through the functions below.
-- - send_feedback(...): saves a survey as the caller, at most 10 in any 24 hours.
-- - has_sent_feedback(): whether the caller has ever sent any, so Home and the
--   Feed can stop asking.
-- - admin_feedback_summary() and admin_feedback(): the page's averages (over
--   every response) and its list (the latest 500), admins only.
--
-- Feedback isn't part of the weekly report, so the report's login can't read it.

-- --- Table -------------------------------------------------------------------------

create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  sent_at timestamptz not null default now(),
  enjoyment smallint check (enjoyment between 1 and 5),
  ease smallint check (ease between 1 and 5),
  recommend smallint check (recommend between 0 and 10),
  improvement text check (char_length(improvement) between 1 and 1000),
  problem text check (char_length(problem) between 1 and 1000),
  constraint feedback_answers_something
    check (num_nonnulls(enjoyment, ease, recommend, improvement, problem) > 0)
);

comment on table public.feedback is
  'Answers to the "Leave feedback" survey, one row per survey sent. Written only by send_feedback(), and read only by admins through admin_feedback() and admin_feedback_summary().';

create index feedback_user_id_sent_at_idx on public.feedback (user_id, sent_at);
create index feedback_sent_at_idx on public.feedback (sent_at desc, id desc);

alter table public.feedback enable row level security;
revoke all on table public.feedback from anon, authenticated;
grant all on table public.feedback to service_role;

-- --- Sending ------------------------------------------------------------------------

create function public.send_feedback(
  p_enjoyment integer default null,
  p_ease integer default null,
  p_recommend integer default null,
  p_improvement text default null,
  p_problem text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  -- Without the spaces and line breaks at either end; blank text is no answer.
  improvement_text text := nullif(regexp_replace(p_improvement, '^\s+|\s+$', '', 'g'), '');
  problem_text text := nullif(regexp_replace(p_problem, '^\s+|\s+$', '', 'g'), '');
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where profiles.id = me and profiles.name_confirmed) then
    raise exception 'Confirm your name first' using errcode = '42501';
  end if;

  if num_nonnulls(p_enjoyment, p_ease, p_recommend, improvement_text, problem_text) = 0 then
    raise exception 'Answer at least one question' using errcode = '22023';
  end if;
  if p_enjoyment not between 1 and 5 or p_ease not between 1 and 5 or p_recommend not between 0 and 10 then
    raise exception 'A rating is off its scale' using errcode = '22023';
  end if;
  if char_length(improvement_text) > 1000 or char_length(problem_text) > 1000 then
    raise exception 'Text is at most 1000 characters' using errcode = '22023';
  end if;

  -- One at a time per person, so the limit can't be dodged by sending several
  -- at once.
  perform pg_advisory_xact_lock(hashtextextended('send_feedback:' || me::text, 0));
  if (select count(*) from public.feedback
        where feedback.user_id = me and feedback.sent_at > now() - interval '24 hours') >= 10 then
    raise exception 'Too much feedback in the last 24 hours' using errcode = '54000';
  end if;

  insert into public.feedback (user_id, enjoyment, ease, recommend, improvement, problem)
    values (me, p_enjoyment, p_ease, p_recommend, improvement_text, problem_text);
end;
$$;

comment on function public.send_feedback(integer, integer, integer, text, text) is
  'Saves the caller''s answers to the feedback survey. Refuses a blank survey, a rating off its scale or text over 1,000 characters (22023), and an 11th within 24 hours (54000).';

create function public.has_sent_feedback()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.feedback where feedback.user_id = (select auth.uid()))
$$;

comment on function public.has_sent_feedback() is
  'Whether the caller has ever sent feedback. Never about anyone else.';

-- --- The admin centre ------------------------------------------------------------------

create function public.admin_feedback_summary()
returns table (
  responses integer,
  enjoyment_count integer,
  ease_count integer,
  recommend_count integer,
  enjoyment_average double precision,
  ease_average double precision,
  recommend_average double precision
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return query
    select count(*)::integer,
           count(sent.enjoyment)::integer,
           count(sent.ease)::integer,
           count(sent.recommend)::integer,
           avg(sent.enjoyment)::double precision,
           avg(sent.ease)::double precision,
           avg(sent.recommend)::double precision
      from public.feedback as sent;
end;
$$;

comment on function public.admin_feedback_summary() is
  'Admins only: how many feedback surveys have been sent, and each rating''s average over the people who answered it (null if nobody has).';

create function public.admin_feedback()
returns table (
  id uuid,
  user_id uuid,
  display_name text,
  sent_at timestamptz,
  enjoyment integer,
  ease integer,
  recommend integer,
  improvement text,
  problem text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return query
    select sent.id, sent.user_id, sender.display_name, sent.sent_at,
           sent.enjoyment::integer, sent.ease::integer, sent.recommend::integer,
           sent.improvement, sent.problem
      from public.feedback as sent
      join public.profiles as sender on sender.id = sent.user_id
      order by sent.sent_at desc, sent.id desc
      limit 500;
end;
$$;

comment on function public.admin_feedback() is
  'Admins only: the latest 500 feedback surveys, newest first, with who sent each. Never an email address.';

revoke all on function
  public.send_feedback(integer, integer, integer, text, text),
  public.has_sent_feedback(),
  public.admin_feedback_summary(),
  public.admin_feedback()
from public, anon;
grant execute on function
  public.send_feedback(integer, integer, integer, text, text),
  public.has_sent_feedback(),
  public.admin_feedback_summary(),
  public.admin_feedback()
to authenticated;

-- Let the Data API see the new functions straight away.
notify pgrst, 'reload schema';
