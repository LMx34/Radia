-- Resetting a forgotten password. Before Supabase sends a recovery email,
-- the server asks whether the address belongs to an account that has a
-- password to reset: an email login that hasn't been linked to Google (a
-- linked account's password was replaced with one nobody knows, so it logs
-- in only with Google). The same rule is canResetPassword in
-- src/features/auth/rules.ts.
--
-- It says whether an address has an account, so only the server's secret
-- key may call it, and it answers only true or false.
create or replace function public.password_reset_allowed(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users
    where lower(users.email) = lower(btrim(coalesce(p_email, '')))
      and users.deleted_at is null
      and coalesce(users.raw_app_meta_data -> 'providers', '[]'::jsonb) ? 'email'
      and coalesce(users.raw_app_meta_data -> 'google_linked', 'false'::jsonb) <> 'true'::jsonb
  );
$$;

revoke all on function public.password_reset_allowed(text) from public, anon, authenticated;
grant execute on function public.password_reset_allowed(text) to service_role;
