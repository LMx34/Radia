-- Radia Agents, run 2 (docs/specs/radia-agents.md): the admins' shared chats
-- with the agent, and the feature plans saved from them.
--
-- - agent_chats and agent_messages: every admin reads and replies to every
--   chat, and whoever started one can delete it. Deleted after 90 days
--   without a message.
-- - agent_plans: kept when their chat goes. Whoever asked for one can delete it.
--
-- Only the app's server writes, for an admin it names. Nobody reads or writes
-- the tables directly, and they're never added to the `reporting` views.
--
-- What's asked and answered is never in an error, as Postgres writes errors to
-- its log: everything is checked first, and refused in fixed words.

create table public.agent_chats (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 80),
  started_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  -- The answer being written, if any, and when it began.
  answer_id uuid,
  answer_started_at timestamptz,
  check ((answer_id is null) = (answer_started_at is null))
);

comment on table public.agent_chats is
  'The admins'' shared chats with Radia Agents. Written only by the agent_* functions, and deleted after 90 days without a message.';

create index agent_chats_last_message_at_idx on public.agent_chats (last_message_at desc, id);

create table public.agent_messages (
  chat_id uuid not null references public.agent_chats (id) on delete cascade,
  position integer not null,
  role text not null check (role in ('user', 'assistant')),
  -- Claude's own message content: what was asked, answered, looked up and found.
  content jsonb not null check (jsonb_typeof(content) = 'array'),
  -- Who asked, on a question only.
  asked_by uuid references public.profiles (id) on delete set null,
  -- Millionths of a US dollar, on Claude's own messages.
  microdollars bigint check (microdollars >= 0),
  created_at timestamptz not null default now(),
  primary key (chat_id, position)
);

comment on table public.agent_messages is
  'Every message of a Radia Agents chat, in Claude''s own format, look-ups and their results included. Never changed once written.';

create table public.agent_plans (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 100),
  plan text not null check (char_length(plan) between 1 and 20000),
  chat_id uuid references public.agent_chats (id) on delete set null,
  asked_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.agent_plans is
  'Feature plans saved from a Radia Agents chat. They stay when the chat is deleted.';

create index agent_plans_chat_id_idx on public.agent_plans (chat_id);

alter table public.agent_chats enable row level security;
alter table public.agent_messages enable row level security;
alter table public.agent_plans enable row level security;
revoke all on table public.agent_chats, public.agent_messages, public.agent_plans from public, anon, authenticated;
grant all on table public.agent_chats, public.agent_messages, public.agent_plans to service_role;

-- --- Reading ---------------------------------------------------------------------

-- Whether an answer that began then may still be under way. The app stops well
-- before 6 minutes, so one older than that has stopped without saying so.
create function private.agent_still_answering(p_started_at timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(p_started_at > now() - interval '6 minutes', false);
$$;

revoke all on function private.agent_still_answering(timestamptz) from public, anon, authenticated;

create function public.agent_list_chats()
returns table (id uuid, title text, started_by uuid, started_by_name text, last_message_at timestamptz, answering boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin_or_server();
  return query
    select chat.id, chat.title, chat.started_by, person.display_name, chat.last_message_at,
           private.agent_still_answering(chat.answer_started_at)
      from public.agent_chats as chat
      left join public.profiles as person on person.id = chat.started_by
      order by chat.last_message_at desc, chat.id
      limit 100;
end;
$$;

comment on function public.agent_list_chats() is
  'Admins and the server: the latest 100 chats, newest activity first, and whether each is being answered. No name once an account is gone.';

create function public.agent_read_chat(p_chat_id uuid)
returns table ("position" integer, role text, content jsonb, asked_by_name text, microdollars bigint, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin_or_server();
  return query
    select message.position, message.role, message.content, person.display_name, message.microdollars, message.created_at
      from public.agent_messages as message
      left join public.profiles as person on person.id = message.asked_by
      where message.chat_id = p_chat_id
      order by message.position;
end;
$$;

comment on function public.agent_read_chat(uuid) is
  'Admins and the server: a chat''s messages in order, with who asked each question. None for a chat that doesn''t exist.';

create function public.agent_list_plans()
returns table (id uuid, title text, plan text, chat_id uuid, asked_by uuid, asked_by_name text, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin_or_server();
  return query
    select saved.id, saved.title, saved.plan, saved.chat_id, saved.asked_by, person.display_name, saved.updated_at
      from public.agent_plans as saved
      left join public.profiles as person on person.id = saved.asked_by
      order by saved.updated_at desc, saved.id;
end;
$$;

comment on function public.agent_list_plans() is 'Admins and the server: every saved plan, the latest change first.';

-- --- Deleting your own -------------------------------------------------------------

create function public.agent_delete_chat(p_chat_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  delete from public.agent_chats as chat where chat.id = p_chat_id and chat.started_by = (select auth.uid());
  if not found then
    raise exception 'Only whoever started a chat can delete it' using errcode = '42501';
  end if;
end;
$$;

comment on function public.agent_delete_chat(uuid) is
  'Admins: deletes a chat you started, with its messages. Its plans stay. 42501 for anyone else''s, or one that doesn''t exist.';

create function public.agent_delete_plan(p_plan_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  delete from public.agent_plans as saved where saved.id = p_plan_id and saved.asked_by = (select auth.uid());
  if not found then
    raise exception 'Only whoever asked for a plan can delete it' using errcode = '42501';
  end if;
end;
$$;

comment on function public.agent_delete_plan(uuid) is
  'Admins: deletes a plan you asked for. 42501 for anyone else''s, or one that doesn''t exist.';

-- --- Answering, by the app's server ------------------------------------------------

create function public.agent_start_answer(p_chat_id uuid, p_asked_by uuid, p_title text, p_content jsonb)
returns table (chat_id uuid, answer_id uuid)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  chat public.agent_chats;
  new_answer constant uuid := pg_catalog.gen_random_uuid();
begin
  if not exists (select 1 from public.admins as person where person.user_id = p_asked_by) then
    raise exception 'Only an admin can ask' using errcode = '42501';
  end if;
  if coalesce(pg_catalog.jsonb_typeof(p_content), 'array') <> 'array' or (p_chat_id is null and p_content is null) then
    raise exception 'That isn''t a question' using errcode = '22023';
  end if;

  if p_chat_id is null then
    if coalesce(pg_catalog.char_length(p_title), 0) not between 1 and 80 then
      raise exception 'A chat needs a title of 1 to 80 characters' using errcode = '22023';
    end if;
    insert into public.agent_chats (title, started_by) values (p_title, p_asked_by) returning * into chat;
  else
    -- Held until the end, so of two questions at once only one goes through.
    select * into chat from public.agent_chats as one where one.id = p_chat_id for update;
    if not found then
      raise exception 'There''s no such chat' using errcode = 'P0002';
    end if;
    if private.agent_still_answering(chat.answer_started_at) then
      raise exception 'The chat is being answered' using errcode = '55006';
    end if;
  end if;

  if p_content is not null then
    insert into public.agent_messages (chat_id, position, role, content, asked_by)
      select chat.id, coalesce(max(message.position), 0) + 1, 'user', p_content, p_asked_by
        from public.agent_messages as message
        where message.chat_id = chat.id;
  end if;
  update public.agent_chats as one
    set answer_id = new_answer,
        answer_started_at = now(),
        last_message_at = case when p_content is null then one.last_message_at else now() end
    where one.id = chat.id;

  return query select chat.id, new_answer;
end;
$$;

comment on function public.agent_start_answer(uuid, uuid, text, jsonb) is
  'The app''s server only: saves an admin''s question and makes this answer the chat''s current one. A null chat starts a new one; null content carries on without a question. Refuses 42501 (not an admin), 55006 (being answered) and P0002 (no such chat).';

create function public.agent_add_messages(p_chat_id uuid, p_answer_id uuid, p_messages jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  last_position integer;
begin
  -- Held until the end, so the chat can't be deleted or taken over meanwhile.
  perform 1 from public.agent_chats as chat where chat.id = p_chat_id and chat.answer_id = p_answer_id for update;
  if not found then
    raise exception 'That answer isn''t the chat''s current one' using errcode = '55000';
  end if;

  if pg_catalog.jsonb_typeof(p_messages) is distinct from 'array' or exists (
    select 1
      from pg_catalog.jsonb_array_elements(p_messages) as given(message)
      where coalesce(given.message ->> 'role', '') not in ('user', 'assistant')
         or pg_catalog.jsonb_typeof(given.message -> 'content') is distinct from 'array'
         or coalesce(given.message ->> 'microdollars', '0') !~ '^\d{1,15}$'
  ) then
    raise exception 'Those aren''t messages' using errcode = '22023';
  end if;

  select coalesce(max(message.position), 0) into last_position
    from public.agent_messages as message where message.chat_id = p_chat_id;
  insert into public.agent_messages (chat_id, position, role, content, microdollars)
    select p_chat_id, last_position + given.place::integer, given.message ->> 'role', given.message -> 'content',
           (given.message ->> 'microdollars')::bigint
      from pg_catalog.jsonb_array_elements(p_messages) with ordinality as given(message, place);
  update public.agent_chats as chat set last_message_at = now() where chat.id = p_chat_id;
end;
$$;

comment on function public.agent_add_messages(uuid, uuid, jsonb) is
  'The app''s server only: adds these messages ({role, content, microdollars}) to the chat in order, all or none. Refuses 55000 once the answer is no longer the chat''s current one.';

create function public.agent_finish_answer(p_chat_id uuid, p_answer_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.agent_chats as chat
    set answer_id = null, answer_started_at = null
    where chat.id = p_chat_id and chat.answer_id = p_answer_id;
$$;

comment on function public.agent_finish_answer(uuid, uuid) is
  'The app''s server only: this answer has ended, so the chat can be asked something else. Does nothing if it''s no longer the current one.';

create function public.agent_save_plan(p_chat_id uuid, p_asked_by uuid, p_plan_id uuid, p_title text, p_plan text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  saved_id uuid;
begin
  if not exists (select 1 from public.admins as person where person.user_id = p_asked_by) then
    raise exception 'Only an admin can ask for a plan' using errcode = '42501';
  end if;
  if coalesce(pg_catalog.char_length(p_title), 0) not between 1 and 100
     or coalesce(pg_catalog.char_length(p_plan), 0) not between 1 and 20000 then
    raise exception 'A plan needs a title of 1 to 100 characters and a text of 1 to 20,000' using errcode = '22023';
  end if;
  perform 1 from public.agent_chats as chat where chat.id = p_chat_id for key share;
  if not found then
    raise exception 'There''s no such chat' using errcode = 'P0002';
  end if;

  if p_plan_id is null then
    insert into public.agent_plans (title, plan, chat_id, asked_by)
      values (p_title, p_plan, p_chat_id, p_asked_by)
      returning id into saved_id;
  else
    -- It still belongs to whoever first asked for it.
    update public.agent_plans as saved
      set title = p_title, plan = p_plan, updated_at = now()
      where saved.id = p_plan_id and saved.chat_id = p_chat_id
      returning saved.id into saved_id;
    if saved_id is null then
      raise exception 'There''s no such plan in that chat' using errcode = 'P0002';
    end if;
  end if;
  return saved_id;
end;
$$;

comment on function public.agent_save_plan(uuid, uuid, uuid, text, text) is
  'The app''s server only: saves a plan from a chat for the admin who asked, or replaces one from the same chat. P0002 for a plan that isn''t from it.';

create function public.agent_purge_chats()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.agent_chats as chat
    where chat.last_message_at < now() - interval '90 days'
      and not private.agent_still_answering(chat.answer_started_at);
$$;

comment on function public.agent_purge_chats() is
  'The app''s server and nightly Cron only: deletes chats with no message for 90 days. Their plans stay.';

-- --- Who may call what ---------------------------------------------------------------

revoke all on function
  public.agent_list_chats(),
  public.agent_read_chat(uuid),
  public.agent_list_plans(),
  public.agent_delete_chat(uuid),
  public.agent_delete_plan(uuid),
  public.agent_start_answer(uuid, uuid, text, jsonb),
  public.agent_add_messages(uuid, uuid, jsonb),
  public.agent_finish_answer(uuid, uuid),
  public.agent_save_plan(uuid, uuid, uuid, text, text),
  public.agent_purge_chats()
from public, anon, authenticated;

grant execute on function
  public.agent_list_chats(),
  public.agent_read_chat(uuid),
  public.agent_list_plans()
to authenticated, service_role;

grant execute on function
  public.agent_delete_chat(uuid),
  public.agent_delete_plan(uuid)
to authenticated;

grant execute on function
  public.agent_start_answer(uuid, uuid, text, jsonb),
  public.agent_add_messages(uuid, uuid, jsonb),
  public.agent_finish_answer(uuid, uuid),
  public.agent_save_plan(uuid, uuid, uuid, text, text),
  public.agent_purge_chats()
to service_role;

-- --- The timer -------------------------------------------------------------------------

-- Every night at 3:30am (Brisbane; Cron runs in UTC, 10 hours behind).
select cron.schedule('radia-agents-purge-chats', '30 17 * * *', 'select public.agent_purge_chats()');

-- Let the Data API see the new tables and functions straight away.
notify pgrst, 'reload schema';
