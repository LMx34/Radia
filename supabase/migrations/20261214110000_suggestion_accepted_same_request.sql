-- Friends via suggestions: a record is marked accepted only when the request
-- it was made with is the one that ended in a friendship. A suggestion request
-- that was declined or cancelled stays unaccepted, even if the two become
-- friends later through another request (search, a profile, or a suggestion
-- again).
--
-- request_friend_from_suggestion() writes requested_at = now() in the same
-- transaction as send_friend_request() inserts the request (created_at
-- defaults to now()), so the two are equal exactly for that request.

create or replace function private.after_friend_request_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.friendships
    where friendships.user_id = old.from_id and friendships.friend_id = old.to_id
  ) then
    update public.suggestion_friend_requests
    set accepted_at = now()
    where suggestion_friend_requests.user_id = old.from_id
      and suggestion_friend_requests.suggested_id = old.to_id
      and suggestion_friend_requests.requested_at = old.created_at
      and suggestion_friend_requests.accepted_at is null;
  end if;
  return null;
end;
$$;

revoke all on function private.after_friend_request_removed() from public;
