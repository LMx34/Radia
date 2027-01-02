-- Radia Agents, run 1 (docs/specs/radia-agents.md): what the admin centre's
-- assistant stands on.
--
-- - agent_pull_requests: what has shipped and what's under way, copied from
--   GitHub every night, before Monday's report and by "Sync now".
-- - agent_query(): one read-only query on the `reporting` views.
-- - agent_spending: what Claude calls cost, and the monthly limit.
--
-- Only admins, and the app's own server, may read any of it. Only the server
-- writes. Nothing here holds or returns a name, email address, song or
-- anything about an upcoming reveal.

-- --- Who may ask ---------------------------------------------------------------

create function private.is_app_server()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select auth.role()), '') = 'service_role';
$$;

create function private.require_admin_or_server()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_app_server() then
    perform private.require_admin();
  end if;
end;
$$;

revoke all on function private.is_app_server(), private.require_admin_or_server() from public, anon, authenticated;

-- --- The pull request history --------------------------------------------------

create table public.agent_pull_requests (
  number integer primary key check (number > 0),
  title text not null,
  description text,
  author text not null,
  labels text[] not null default '{}',
  state text not null check (state in ('open', 'merged')),
  opened_at timestamptz not null,
  merged_at timestamptz,
  updated_at timestamptz not null,
  check ((state = 'merged') = (merged_at is not null))
);

comment on table public.agent_pull_requests is
  'Radia''s pull requests, copied from GitHub for Radia Agents: every merged one, and the team''s open ones. Written only by agent_save_sync().';

create index agent_pull_requests_opened_at_idx on public.agent_pull_requests (opened_at desc, number desc);

create table private.agent_sync (
  id boolean primary key default true check (id),
  last_synced_at timestamptz,
  last_failed_at timestamptz,
  -- When the last sync that saved began reading GitHub.
  last_read_at timestamptz
);

comment on table private.agent_sync is 'One row: when the pull requests were last synced, and when that last failed.';

insert into private.agent_sync default values;

alter table public.agent_pull_requests enable row level security;
alter table private.agent_sync enable row level security;
revoke all on table public.agent_pull_requests, private.agent_sync from public, anon, authenticated;
grant all on table public.agent_pull_requests to service_role;

create function public.agent_save_sync(p_pull_requests jsonb, p_remove integer[], p_read_at timestamptz default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- Never later than now, or a wrong clock could block the syncs after it.
  read_at constant timestamptz := least(coalesce(p_read_at, now()), now());
begin
  -- One sync at a time, so two can't wait on each other's rows.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('radia-agent-sync'));

  -- A sync that began reading before the last one saved has older news, so
  -- it's ignored: it could bring back one that has closed since.
  if read_at < (select sync.last_read_at from private.agent_sync as sync) then
    return;
  end if;

  begin
    insert into public.agent_pull_requests as kept
      (number, title, description, author, labels, state, opened_at, merged_at, updated_at)
    select distinct on (given.number)
           given.number, given.title, given.description, given.author, coalesce(given.labels, '{}'),
           given.state, given.opened_at, given.merged_at, given.updated_at
      from pg_catalog.jsonb_to_recordset(coalesce(p_pull_requests, '[]'::jsonb)) as given(
        number integer, title text, description text, author text, labels text[], state text,
        opened_at timestamptz, merged_at timestamptz, updated_at timestamptz)
      order by given.number, given.updated_at desc
    on conflict (number) do update
      set title = excluded.title, description = excluded.description, author = excluded.author,
          labels = excluded.labels, state = excluded.state, opened_at = excluded.opened_at,
          merged_at = excluded.merged_at, updated_at = excluded.updated_at
      -- A slower sync never puts back an older copy.
      where excluded.updated_at >= kept.updated_at;

    delete from public.agent_pull_requests as gone where gone.number = any (coalesce(p_remove, '{}'));
  exception when others then
    -- Postgres's own message can quote the pull request, and would be logged.
    raise exception 'The pull requests couldn''t be saved' using errcode = sqlstate;
  end;

  update private.agent_sync set last_synced_at = now(), last_read_at = read_at where id;
end;
$$;

comment on function public.agent_save_sync(jsonb, integer[], timestamptz) is
  'The app''s server only: adds or updates these pull requests, removes the numbers in p_remove, and records that the sync worked. Does nothing if a sync that began reading GitHub after p_read_at has already saved.';

create function public.agent_sync_failed()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update private.agent_sync set last_failed_at = now() where id;
$$;

comment on function public.agent_sync_failed() is 'The app''s server only: records that a sync failed. The history stays as it was.';

create function public.agent_sync_status()
returns table (last_synced_at timestamptz, last_failed_at timestamptz, merged integer, open integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin_or_server();
  return query
    select sync.last_synced_at, sync.last_failed_at,
           (select count(*) from public.agent_pull_requests as pull where pull.state = 'merged')::integer,
           (select count(*) from public.agent_pull_requests as pull where pull.state = 'open')::integer
      from private.agent_sync as sync;
end;
$$;

comment on function public.agent_sync_status() is
  'Admins and the server: when the pull requests were last synced and last failed to, and how many are merged and open.';

create function public.agent_search_pull_requests(p_words text, p_state text, p_from date, p_to date)
returns table (
  number integer,
  title text,
  author text,
  state text,
  labels text[],
  opened_at timestamptz,
  merged_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin_or_server();
  return query
    select pull.number, pull.title, pull.author, pull.state, pull.labels, pull.opened_at, pull.merged_at
      from public.agent_pull_requests as pull
      where (p_state is null or pull.state = p_state)
        and (p_from is null or (pull.opened_at at time zone 'Australia/Brisbane')::date >= p_from)
        and (p_to is null or (pull.opened_at at time zone 'Australia/Brisbane')::date <= p_to)
        -- Every word must start a word somewhere in the title, description or
        -- labels ("record" finds "records", "7" doesn't find "17"). Each mark
        -- in it is escaped, so it's plain text.
        and not exists (
          select 1
            from pg_catalog.regexp_split_to_table(pg_catalog.lower(coalesce(p_words, '')), '\s+') as wanted(word)
            where wanted.word <> ''
              and pg_catalog.lower(pg_catalog.concat_ws(' ', pull.title, pull.description, pg_catalog.array_to_string(pull.labels, ' ')))
                !~ ((case when wanted.word ~ '^[[:alnum:]]' then '(^|[^[:alnum:]])' else '' end)
                    || pg_catalog.regexp_replace(wanted.word, '([^[:alnum:]])', '\\\1', 'g')))
      order by pull.opened_at desc, pull.number desc
      limit 20;
end;
$$;

comment on function public.agent_search_pull_requests(text, text, date, date) is
  'Admins and the server: the latest 20 pull requests with all these words, in this state, opened between these Brisbane dates (both included). Null means any. Without descriptions.';

create function public.agent_read_pull_request(p_number integer)
returns table (
  number integer,
  title text,
  author text,
  state text,
  labels text[],
  opened_at timestamptz,
  merged_at timestamptz,
  description text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin_or_server();
  return query
    select pull.number, pull.title, pull.author, pull.state, pull.labels, pull.opened_at, pull.merged_at, pull.description
      from public.agent_pull_requests as pull
      where pull.number = p_number;
end;
$$;

comment on function public.agent_read_pull_request(integer) is 'Admins and the server: one pull request, with its description.';

-- --- Read-only SQL on the reporting views ------------------------------------------

-- The role queries run as. It can't log in, and can read the reporting views
-- and nothing else of Radia's. (Not radia_reporter, which is a login.)
create role radia_agent with nologin noinherit nocreatedb nocreaterole noreplication nobypassrls;

comment on role radia_agent is
  'What Radia Agents'' queries run as (private.agent_run_query). Reads the reporting schema''s anonymous views, and nothing else. Never grant it anything outside reporting.';

grant usage on schema reporting to radia_agent;
grant select on all tables in schema reporting to radia_agent;

-- Runs one query, already checked to be a single select, and gives its first
-- 200 rows. It belongs to radia_agent, so that's whose rights the query has.
--
-- Rights alone aren't enough: every role may read the system catalogues and
-- use pg_net. So Postgres first reads the query without running it, by making
-- it a temporary view, and the view's stored form lists every table and
-- function it really refers to, by ID, however they were written. Only the
-- reporting views and harmless built-in functions are allowed. Then that same
-- view is read, so what was checked is exactly what runs.
--
-- Postgres logs every error that leaves a function, with the query it was
-- running. So nothing of the query or its results is in an error: refusals
-- have fixed words, and a mistake in the query is given back as `problem`.
create function private.agent_run_query(p_sql text)
returns table (rows jsonb, truncated boolean, problem text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  most constant integer := 200;
  -- In bytes, well above what the agent is shown (20,000 characters).
  most_bytes constant integer := 200000;
  -- Built-in functions that depend on the time zone or date style, which
  -- Postgres therefore calls "stable". The rest of that kind includes ones
  -- that read settings and tables, so only these are allowed.
  allowed constant text[] := array[
    'age', 'array_to_json', 'array_to_string', 'concat', 'concat_ws', 'date', 'date_bin', 'date_part', 'date_trunc',
    'extract', 'format', 'generate_series', 'interval', 'json_build_array', 'json_build_object', 'jsonb_build_array',
    'jsonb_build_object', 'make_timestamptz', 'now', 'overlaps', 'row_to_json', 'statement_timestamp', 'time',
    'timestamp', 'timestamptz', 'timezone', 'to_char', 'to_date', 'to_json', 'to_jsonb', 'to_number', 'to_timestamp',
    'transaction_timestamp'];
  -- The parts a stored query may be made of, by Postgres's names for them:
  -- ordinary selects, and nothing else. Anything not listed is refused, as
  -- each part can name types and functions in its own way (xmltable and
  -- json_table, for example), which the checks below wouldn't see.
  parts constant text[] := array[
    'AGGREF', 'ALIAS', 'ARRAYCOERCEEXPR', 'ARRAYEXPR', 'BOOLEANTEST', 'BOOLEXPR', 'CASEEXPR', 'CASETESTEXPR', 'CASEWHEN',
    'COALESCEEXPR', 'COERCEVIAIO', 'COLLATEEXPR', 'COMMONTABLEEXPR', 'CONST', 'DISTINCTEXPR', 'FIELDSELECT', 'FROMEXPR',
    'FUNCEXPR', 'GROUPINGFUNC', 'GROUPINGSET', 'JOINEXPR', 'MINMAXEXPR', 'NAMEDARGEXPR', 'NULLIFEXPR', 'NULLTEST',
    'OPEXPR', 'PARAM', 'QUERY', 'RANGETBLENTRY', 'RANGETBLFUNCTION', 'RANGETBLREF', 'RELABELTYPE', 'ROWCOMPAREEXPR',
    'ROWEXPR', 'RTEPERMISSIONINFO', 'SCALARARRAYOPEXPR', 'SETOPERATIONSTMT', 'SORTGROUPCLAUSE', 'SQLVALUEFUNCTION', 'SUBLINK', 'SUBSCRIPTINGREF',
    'TARGETENTRY', 'VAR', 'WINDOWCLAUSE', 'WINDOWFUNC'];
  -- The types it may use, arrays of them included. The rest have ones that
  -- look things up in the system catalogues: regclass turns an ID into a
  -- table's name, aclitem into a role's, and some catalogues' own row types
  -- have such columns.
  types constant text[] := array[
    'bool', 'bpchar', 'date', 'daterange', 'float4', 'float8', 'int2', 'int4', 'int8', 'interval', 'json', 'jsonb',
    'jsonpath', 'numeric', 'record', 'text', 'time', 'timestamp', 'timestamptz', 'timetz', 'tstzrange', 'unknown',
    'uuid', 'varchar'];
  parsed text;
  own oid;
  answer refcursor;
  one jsonb;
  size bigint := 0;
  found_rows jsonb[] := '{}';
  more boolean := false;
  mistake text;
begin
  begin
    execute 'create temporary view radia_agent_query as ' || p_sql;
  exception
    when undefined_table or invalid_schema_name or insufficient_privilege then
      raise exception 'Only the reporting views can be read, each with its schema (reporting.people)' using errcode = '42501';
    when feature_not_supported or invalid_table_definition then
      raise exception 'Only a single select is allowed, and each column needs its own name' using errcode = '22023';
    when query_canceled then
      raise exception 'The query took too long' using errcode = '57014';
    when others then
      if sqlstate !~ '^(21|22|42)' then
        raise exception 'The query couldn''t be run' using errcode = sqlstate;
      end if;
      return query select '[]'::jsonb, false, sqlerrm;
      return;
  end;

  own := 'pg_temp.radia_agent_query'::pg_catalog.regclass;
  select rewrite.ev_action::text into strict parsed from pg_catalog.pg_rewrite as rewrite where rewrite.ev_class = own;

  -- What it's made of. (current_date and the like are 0 to 8; the rest of that
  -- part is current_user, current_schema and so on.)
  if exists (
    select 1
      from pg_catalog.regexp_matches(parsed, '\{([A-Za-z_]+)', 'g') as mentioned(part)
      where mentioned.part[1] <> all (parts)
  ) or parsed ~ '\{SQLVALUEFUNCTION :op (9|\d\d)' then
    raise exception 'That query uses SQL that isn''t allowed: keep to ordinary selects, joins, groups and windows' using errcode = '42501';
  end if;

  -- Tables and views.
  if exists (
    select 1
      from pg_catalog.regexp_matches(parsed, ':relid (\d+)', 'g') as mentioned(id)
      left join pg_catalog.pg_class as relation on relation.oid = mentioned.id[1]::oid
      where mentioned.id[1] <> '0'
        and relation.oid is distinct from own
        and not coalesce(relation.relkind = 'v' and relation.relnamespace = 'reporting'::pg_catalog.regnamespace, false)
  ) then
    raise exception 'Only the reporting views can be read, each with its schema (reporting.people)' using errcode = '42501';
  end if;

  -- Functions, aggregates and window functions.
  if exists (
    select 1
      from pg_catalog.regexp_matches(parsed, ':(?:funcid|aggfnoid|winfnoid) (\d+)', 'g') as mentioned(id)
      left join pg_catalog.pg_proc as routine on routine.oid = mentioned.id[1]::oid
      where not coalesce(
        routine.pronamespace = 'pg_catalog'::pg_catalog.regnamespace
        and not routine.prosecdef
        and (routine.prokind in ('a', 'w')
             or (routine.provolatile = 'i' and routine.proname !~ '^(pg_|xml)')
             or (routine.provolatile = 's' and routine.proname = any (allowed))), false)
  ) then
    raise exception 'That query uses a function that isn''t allowed: only common built-in ones are' using errcode = '42501';
  end if;

  -- Operators: the built-in ones only. They're stored one by one
  -- (":opno 96") or, when rows are compared, in lists (":opnos (o 96 98)").
  if exists (
    select 1
      from (
        select one.id[1] from pg_catalog.regexp_matches(parsed, ':opno (\d+)', 'g') as one(id)
        union
        select pg_catalog.regexp_split_to_table(list.ids[1], ' ') from pg_catalog.regexp_matches(parsed, ':opnos \(o ([\d ]+)\)', 'g') as list(ids)
      ) as mentioned(id)
      left join pg_catalog.pg_operator as operator on operator.oid = mentioned.id::oid
      where operator.oprnamespace is distinct from 'pg_catalog'::pg_catalog.regnamespace
  ) then
    raise exception 'That operator isn''t allowed' using errcode = '42501';
  end if;

  -- Types: the ordinary ones, and the reporting views' own rows. They're
  -- stored in the same two ways (":vartype 23", ":coltypes (o 23 25)").
  if exists (
    select 1
      from (
        select one.id[1] from pg_catalog.regexp_matches(parsed, ':\w*type(?:id)? (\d+)', 'gi') as one(id)
        union
        select pg_catalog.regexp_split_to_table(list.ids[1], ' ') from pg_catalog.regexp_matches(parsed, ':\w*types \(o ([\d ]+)\)', 'gi') as list(ids)
      ) as mentioned(id)
      join pg_catalog.pg_type as kind on kind.oid = mentioned.id::oid
      left join pg_catalog.pg_type as element on element.oid = kind.typelem and kind.typcategory = 'A'
      where not (
        coalesce(element.typnamespace, kind.typnamespace) = 'reporting'::pg_catalog.regnamespace
        or (coalesce(element.typnamespace, kind.typnamespace) = 'pg_catalog'::pg_catalog.regnamespace
            and coalesce(element.typname, kind.typname) = any (types)))
  ) then
    raise exception 'That type isn''t allowed: keep to text, numbers, dates, times, true or false, and json' using errcode = '42501';
  end if;

  -- One row at a time, so it stops as soon as there's enough: one more than
  -- the most, to know whether there were more, or too much to hold.
  begin
    open answer for execute 'select pg_catalog.to_jsonb(answer) from pg_temp.radia_agent_query as answer';
    loop
      fetch answer into one;
      exit when not found;
      size := size + pg_catalog.pg_column_size(one);
      more := pg_catalog.cardinality(found_rows) = most or size > most_bytes;
      exit when more;
      found_rows := found_rows || one;
    end loop;
    close answer;
  exception when others then
    if sqlstate !~ '^(21|22|42)' then
      raise exception 'The query couldn''t be run' using errcode = sqlstate;
    end if;
    mistake := sqlerrm;
  end;
  drop view pg_temp.radia_agent_query;

  if mistake is null and more and pg_catalog.cardinality(found_rows) = 0 then
    mistake := 'a single row of the answer is too big: ask for shorter values';
  end if;
  if mistake is not null then
    return query select '[]'::jsonb, false, mistake;
  else
    return query select pg_catalog.to_jsonb(found_rows), more, null::text;
  end if;
end;
$$;

-- It has to belong to radia_agent, which needs these rights only for a moment.
grant radia_agent to postgres with inherit false, set true;
grant usage, create on schema private to radia_agent;
alter function private.agent_run_query(text) owner to radia_agent;
set role radia_agent;
revoke all on function private.agent_run_query(text) from public, anon, authenticated, service_role;
grant execute on function private.agent_run_query(text) to postgres;
reset role;
revoke all on schema private from radia_agent;

-- The way in. It checks who's asking, and that there's one statement and it's
-- a select. Text in quotes is set aside first, so what's in it can't be
-- mistaken for SQL, and the few ways of writing that could hide where a quote
-- ends (comments, dollar quotes, escapes) are refused.
--
-- PostgREST applies the function's own statement_timeout to the whole call.
create function public.agent_query(p_sql text)
returns table (rows jsonb, truncated boolean, problem text)
language plpgsql
volatile
security definer
set search_path = ''
set statement_timeout = '10s'
as $$
declare
  query text := pg_catalog.btrim(coalesce(p_sql, ''), E' \t\r\n');
  outside text;
begin
  perform private.require_admin_or_server();

  if pg_catalog.right(query, 1) = ';' then
    query := pg_catalog.rtrim(pg_catalog.left(query, -1), E' \t\r\n');
  end if;
  if query !~* '^(select|with)\y' then
    raise exception 'Only a single select is allowed' using errcode = '22023';
  end if;
  if pg_catalog.length(query) > 10000 then
    raise exception 'That query is too long' using errcode = '22023';
  end if;

  -- Each piece of quoted text becomes a lone quote mark.
  outside := pg_catalog.regexp_replace(query, '''[^'']*''|"[^"]*"', '''', 'g');
  if outside ~ ';' then
    raise exception 'Only one statement at a time' using errcode = '22023';
  end if;
  if outside ~ '--|/\*|\$|\\|"' or outside ~* '(^|[^a-z0-9_])(e|u&)''' then
    raise exception 'Comments, dollar quotes and escaped text aren''t allowed: use plain quotes' using errcode = '22023';
  end if;

  return query select answer.rows, answer.truncated, answer.problem from private.agent_run_query(query) as answer;
end;
$$;

comment on function public.agent_query(text) is
  'Admins and the server: runs one select on the reporting views, as radia_agent, for 10 seconds at most. Gives at most 200 rows, and whether there were more, or what was wrong with the query (problem), which is never raised as an error because Postgres would log the query with it.';

-- --- Spending ------------------------------------------------------------------------

create table public.agent_spending (
  id uuid primary key default gen_random_uuid(),
  purpose text not null check (purpose in ('chat', 'report')),
  model text not null,
  -- Millionths of a US dollar: the most it could cost until it's settled,
  -- then what it did.
  microdollars bigint not null check (microdollars >= 0),
  set_aside_at timestamptz not null default now(),
  settled_at timestamptz
);

comment on table public.agent_spending is
  'One row per Claude call Radia Agents makes: what it cost, or could cost at most until it reports back. Never what was asked. Written only by agent_set_aside() and agent_settle().';

create index agent_spending_set_aside_at_idx on public.agent_spending (set_aside_at);

alter table public.agent_spending enable row level security;
revoke all on table public.agent_spending from public, anon, authenticated;
grant all on table public.agent_spending to service_role;

-- This calendar month's spending, Brisbane time.
create function private.agent_month_totals()
returns table (chat bigint, report bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with this_month as (
    select pg_catalog.date_trunc('month', now() at time zone 'Australia/Brisbane') as starts
  )
  select coalesce(sum(spent.microdollars) filter (where spent.purpose = 'chat'), 0)::bigint,
         coalesce(sum(spent.microdollars) filter (where spent.purpose = 'report'), 0)::bigint
    from this_month
    left join public.agent_spending as spent
      on spent.set_aside_at >= this_month.starts at time zone 'Australia/Brisbane'
     and spent.set_aside_at < (this_month.starts + interval '1 month') at time zone 'Australia/Brisbane';
$$;

revoke all on function private.agent_month_totals() from public, anon, authenticated;

create function public.agent_set_aside(p_purpose text, p_model text, p_max_microdollars bigint)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- The same as AGENT_MONTHLY_LIMIT_USD and AGENT_REPORT_RESERVE_USD in
  -- src/config.ts (the database rules check that they are).
  month_limit constant bigint := 10000000;
  kept_for_reports constant bigint := 3000000;
  spent record;
  new_id uuid;
begin
  if p_purpose is null or p_purpose not in ('chat', 'report') or p_model is null
     or p_max_microdollars is null or p_max_microdollars <= 0 then
    raise exception 'That isn''t a call that can be paid for' using errcode = '22023';
  end if;

  -- One at a time, so two calls can't both take the last of the money.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('radia-agent-spending'));
  select totals.chat, totals.report into spent from private.agent_month_totals() as totals;

  if spent.chat + spent.report + p_max_microdollars > month_limit
     or (p_purpose = 'chat' and spent.chat + p_max_microdollars > month_limit - kept_for_reports) then
    return null;
  end if;

  insert into public.agent_spending (purpose, model, microdollars)
    values (p_purpose, p_model, p_max_microdollars)
    returning id into new_id;
  return new_id;
end;
$$;

comment on function public.agent_set_aside(text, text, bigint) is
  'The app''s server only: sets aside the most a Claude call could cost, before it''s made. Null when that would pass the month''s limit, or chat''s share of it.';

create function public.agent_settle(p_id uuid, p_microdollars bigint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.agent_spending as spent
    set microdollars = p_microdollars, settled_at = now()
    where spent.id = p_id;
  if not found then
    raise exception 'There''s no such call' using errcode = 'P0002';
  end if;
end;
$$;

comment on function public.agent_settle(uuid, bigint) is 'The app''s server only: replaces what was set aside for a call with what it cost.';

create function public.agent_month_spending()
returns table (chat_microdollars bigint, report_microdollars bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin_or_server();
  return query select totals.chat, totals.report from private.agent_month_totals() as totals;
end;
$$;

comment on function public.agent_month_spending() is
  'Admins and the server: this calendar month''s spending on chat and on reports, Brisbane time, in millionths of a US dollar.';

-- --- Who may call what -----------------------------------------------------------------

revoke all on function
  public.agent_query(text),
  public.agent_search_pull_requests(text, text, date, date),
  public.agent_read_pull_request(integer),
  public.agent_sync_status(),
  public.agent_month_spending(),
  public.agent_save_sync(jsonb, integer[], timestamptz),
  public.agent_sync_failed(),
  public.agent_set_aside(text, text, bigint),
  public.agent_settle(uuid, bigint)
from public, anon, authenticated;

grant execute on function
  public.agent_query(text),
  public.agent_search_pull_requests(text, text, date, date),
  public.agent_read_pull_request(integer),
  public.agent_sync_status(),
  public.agent_month_spending()
to authenticated, service_role;

grant execute on function
  public.agent_save_sync(jsonb, integer[], timestamptz),
  public.agent_sync_failed(),
  public.agent_set_aside(text, text, bigint),
  public.agent_settle(uuid, bigint)
to service_role;

-- --- The timer --------------------------------------------------------------------------

-- Asks the app to sync, with the timer's password, as the notifications'
-- timer does. The test project has no site address, so it calls nothing.
create function private.sync_agent_history()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  site_url text;
  secret text;
begin
  select decrypted_secret into site_url from vault.decrypted_secrets where name = 'radia_site_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'radia_cron_secret';
  if site_url is null or secret is null then
    return;
  end if;
  perform net.http_post(
    url := site_url || '/api/agents/sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;

revoke all on function private.sync_agent_history() from public, anon, authenticated;

-- Every night at 3:45am, and on Mondays at 1:15pm, just before the weekly
-- report (Brisbane; Cron runs in UTC, 10 hours behind).
select cron.schedule('radia-agents-sync-nightly', '45 17 * * *', 'select private.sync_agent_history()');
select cron.schedule('radia-agents-sync-monday', '15 3 * * 1', 'select private.sync_agent_history()');

-- Let the Data API see the new tables and functions straight away.
notify pgrst, 'reload schema';
