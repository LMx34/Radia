# Your own local Supabase

For work that needs database changes you don't want on the shared test project
yet (a big feature, lots of trial migrations). It runs on your computer in
Docker, so nobody else sees it and you can wipe it whenever you like.

It's built from the migrations in `supabase/migrations/`, so it has exactly
`main`'s database (plus your branch's migrations), without anyone else's
unmerged tables.

## Once

1. Install and start Docker Desktop.
2. If the CLI fails to download `postgrest:vXX.Y` ("not found"), your folder is
   linked to the test project and copied a PostgREST version with no image.
   Move `supabase/.temp/rest-version` aside and start again.

## Each time

```
npx supabase start          # first run downloads a few GB of images
npm run db:use -- local     # point npm run dev and the scripts at it
npm run db:seed-local       # made-up people, a group and picks (safe to re-run)
npm run dev                 # open http://127.0.0.1:3000
```

- Log in as `radia-local-you@example.com`, password `radia-local`.
- Studio (browse the tables): http://127.0.0.1:54323. Emails it sends
  (password resets): http://127.0.0.1:54324.
- `npm run db:use -- test` goes back to the shared test project, and
  `npm run db:use` says which one is in use. Restart `npm run dev` after
  switching.
- `npx supabase stop` stops it (the data stays); `npx supabase db reset`
  wipes it and runs every migration again (then seed again).

## How the switch works

`npm run db:use -- local` keeps your test settings in `.env.supabase-test`,
then writes `.env.development.local` with the local stack's addresses and
keys, your other test settings (Spotify and so on), and anything in
`.env.supabase-local-extra` (settings you want only locally). Git ignores all
of them. The usual guards still apply: nothing here reads `.env.local`, and the
seed script stops unless the settings point at this computer.

## Migrations

- Write them in `supabase/migrations/` and apply them locally with
  `npx supabase db reset` (or `npx supabase migration up`). This never touches
  the shared test project, so you don't need the group chat's go-ahead yet.
- Regenerate the types from your local database:
  `npx supabase gen types typescript --local > src/lib/database.types.ts`.
- When you're ready to share, follow "Writing a migration" in
  `.claude/rules/database.md`: agree it in the group chat, pull `main`, rename
  your migration so its timestamp comes after `main`'s newest, and push it to
  the test project.

## What doesn't work locally

- **Google login** needs its own Google OAuth client for
  `http://127.0.0.1:54321`. Email accounts cover everything else.
- **Notifications** stay quiet: Vault has no keys locally. Don't run
  `npm run notifications:setup` against it.
- **Your phone** can't reach `127.0.0.1`. Test on a Vercel preview instead.
