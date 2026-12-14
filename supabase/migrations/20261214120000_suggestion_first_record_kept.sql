-- Friends via suggestions: the first record for a pair never changes. When a
-- tap makes two people friends straight away (they'd asked you), it's
-- recorded as sent and accepted at once only if there's no record yet; an
-- earlier suggestion request that was cancelled stays unaccepted, as
-- declined and cancelled ones always do.

create or replace function public.request_friend_from_suggestion(p_person_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  before text;
  linked text;
begin
  if me is null then
    raise exception 'Please log in first.' using errcode = '42501';
  end if;
  before := private.relation(me, p_person_id);
  linked := public.send_friend_request(p_person_id);

  if before = 'none' and linked = 'sent' then
    insert into public.suggestion_friend_requests (user_id, suggested_id, requested_at)
    values (me, p_person_id, now())
    on conflict (user_id, suggested_id) do nothing;
  elsif before = 'received' and linked = 'friend' then
    insert into public.suggestion_friend_requests (user_id, suggested_id, requested_at, accepted_at)
    values (me, p_person_id, now(), now())
    on conflict (user_id, suggested_id) do nothing;
  end if;
  return linked;
end;
$$;
