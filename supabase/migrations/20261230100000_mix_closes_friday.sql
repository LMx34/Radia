-- The Midweek Mix closes on Friday at 23:59:59 Brisbane time, instead of
-- Thursday (Lewis, 30 December 2026), so people have Friday night to answer.
-- It still opens on Tuesday at 00:00:00.

-- New prompts, and prompts whose date is corrected. Only the "+ 3" is new
-- (it was "+ 2"). Replaced, so it keeps its trigger and its grants.
create or replace function private.fill_mix_prompt_times()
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
    (new.opens_on + 3 + time '23:59:59') at time zone 'Australia/Brisbane'
  );
  return new;
end;
$$;

comment on column public.mix_prompts.closes_at is
  'Leave empty: worked out from opens_on (Friday 23:59:59, Brisbane time). Answers are refused from this moment.';

-- Prompts already added, from the one for Tuesday 29 December 2026 on: their
-- closing time was stored when they were added. Earlier ones really did close
-- on their Thursday, so they stay as they are, and so does any prompt given
-- its own closing time (such as a test prompt).
update public.mix_prompts
set closes_at = (opens_on + 3 + time '23:59:59') at time zone 'Australia/Brisbane'
where opens_on >= date '2026-12-29'
  and closes_at = (opens_on + 2 + time '23:59:59') at time zone 'Australia/Brisbane';
