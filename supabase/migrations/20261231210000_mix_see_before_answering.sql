-- "Answer to see" goes (Lewis, 31 December 2026): once a Midweek Mix prompt
-- has opened, you can see your people's answers to it whether or not you've
-- answered it yourself, so other people's songs can inspire yours.
--
-- Only which prompts count changes: it was the ones that had closed, or that
-- you'd answered. Who your people are doesn't change, and answers to a prompt
-- that hasn't opened stay hidden. Every rule that asks this function follows:
-- reading answers and, through them, their comments, likes and views, and
-- counting listens and Spotify opens. Replaced, so it keeps its grants.
create or replace function private.my_mix_prompt_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select mix_prompts.id
  from public.mix_prompts
  where mix_prompts.opens_at <= now()
$$;

comment on function private.my_mix_prompt_ids() is
  'The Midweek Mix prompts whose answers the caller may see (their own people''s only): every prompt that has opened.';

comment on table public.mix_answers is
  'One song per person per Midweek Mix prompt. Once the prompt has opened, the person''s own connections can read their answer, whether or not they have answered it.';

-- public.mix_answerers stays for now: the site calls it until the version
-- that goes with this change is live.
