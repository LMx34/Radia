---
paths:
  - "src/app/(app)/people/**"
  - "src/app/(app)/groups/**"
  - "src/app/(app)/add/**"
  - "src/app/(app)/join/**"
  - "src/app/(auth)/**"
  - "src/features/auth/**"
  - "src/app/api/people/**"
  - "src/features/codes/**"
  - "src/features/people/**"
  - "src/features/groups/**"
  - "src/features/first-friends/**"
  - "src/features/lock-ins/**"
  - "scripts/setup/set-owner.mjs"
---

# Friends, groups and sign-up

## Codes

- **Format.** A code is 8 capital letters and digits, without the easily confused 0, O, 1, I and L. It's shown in two halves, like K7MP-3QXR.
- **Personal codes.** Everyone has a personal code and QR code. Entering it or scanning it makes you mutual friends straight away, with no request. Anyone can replace their own code.
- **Group codes.** Each group has its own invite code and QR code. Only the creator can replace it.
- **Links.** QR codes open `/add/CODE` (a person) or `/join/CODE` (a group).
  - A logged-in person gets one confirming tap: "Add friend" or "Join group".
  - A logged-out person goes to sign-up, which says who invited them. They're connected once they've signed up.
  - If the code has been replaced, sign-up says so, and they can still sign up.
- **Link previews.** Shared in iMessage, WhatsApp and the like, an invite link shows a preview card: "Sam invited you to Radia" or "Join Sunday Club on Radia", then "Pick a song every week. See your friends’ picks on Sunday at 1pm.", with a picture of the stereo and the name in rose.
  - **How.** The apps that make previews are recognised by their User-Agent (`src/features/codes/link-preview-bots.ts`: Next's own list plus a few more, and never an app's built-in browser). For a logged-out invite link, the proxy shows them `src/app/(auth)/invite-preview/[kind]/[code]` at the same address instead of sending them to sign-up. People still go to sign-up.
  - **Privacy.** Only the name of the person or group, looked up on the server as sign-up does (`src/features/codes/look-up-invite.ts`). Never photos, member counts or songs, and the page asks search engines not to index it.
  - **Unknown or replaced codes** get a general "You’ve been invited to Radia" card, not an error.
  - **The picture** is drawn by `src/features/codes/share-card/draw.tsx` with `next/og`, using TrueType copies of Damion and Outfit (OFL) and a copy of the stereo without its printing.
    - **Emoji are left out** of the name in the picture, so "Sunday Club 🎶" is drawn "Sunday Club" (Lewis's choice, 7 December 2026). A name that's only emoji gets the general heading. The card's title keeps the whole name.
    - **Names its fonts can't draw** (Chinese, Arabic and other alphabets) get the general heading in the picture; the card's title still has the name. Otherwise `next/og` would fetch the missing characters from Google Fonts or a public emoji library while it draws, sending part of the name there (`font-coverage.ts` checks the font's own list of characters).
    - **A code that matches** gets `/invite-preview/add|join/CODE/card/VERSION`, where VERSION is a short fingerprint of the name (`cardVersion` in `invite-preview.ts`). A changed name or a replaced code always gives a new address, so no chat app or Vercel server shows a picture kept from before. If the fingerprint no longer matches the code, that address sends you to the general card without drawing anything. The same code written another way (lower case, with a dash, or under the wrong one of `/add` and `/join`) is sent to the proper address first, also without drawing. Vercel's servers keep each one for a day.
    - **A code that doesn't match** gets the one shared general picture, `/invite-preview/card`, drawn once when the site is built. So a made-up code never has a picture of its own drawn.
    - **A query string** on an invite picture's address (`?x=1`) is dropped by the proxy with a redirect, because Vercel keeps pictures by their whole address and would otherwise draw one afresh for each. The site's own picture keeps its query string, which is Next's version of it.
    - **Drawn at build time.** `draw.tsx` reads its fonts and the stereo as it loads, not while drawing, so Next draws the pictures that never change (the site's own and the general one) when the site is built. Those are plain files, which a query string can't have drawn again. Reading them inside `drawShareCard` would make them be drawn on request again (`npx next build` shows them as `○`, not `ƒ`).
    - **Accents typed as their own mark** (e + ¨) are put together with their letter (ë) before drawing, because `next/og` would draw the mark after the letter.
  - **Every other link** gets a plain Radia card (`src/app/opengraph-image.tsx` and the root layout's `openGraph`), drawn once when the site is built.
  - **Sign-up** still does its own lookup of the code, because it tells a failed lookup apart from a code that doesn't match.
  - **The description's day and time** come from `REVEAL_SCHEDULE` in `src/config.ts`.
  - **Testing a real preview.** iMessage and WhatsApp remember a link's preview, so test with a link they haven't seen, such as one with `?v=2` added. (Messenger may still show the card it has for the link without it, since the card's own address leaves `?v=2` out.)
  - **`npm run test:link-previews`** checks the cards the way the preview services see them, logged out, against `npm run dev` or a branch's preview (`-- <preview address>`), with temporary test accounts.

## Friend requests

- **Search.** On People, anyone can search everyone by name after typing at least 2 letters. It shows at most 10 results, with names and photos only.
- **Sending.** "Add friend" sends a request, from search results or from the profile of anyone who isn't your friend.
- **A stranger's profile** (Lewis, 2 January 2027; `src/features/people/stranger-profile.tsx`), opened from their name on a post, shows only their name, photo, the friends you have in common, the friend request buttons and "You’ll see each other’s songs once you’re friends.". Never their picks, how many, their streak, when they joined or their groups.
- **Answering.** Accepting makes you mutual friends. Declining just removes the request, and the sender isn't told.
- **Asking each other.** If two people ask each other, they become friends straight away.
- **The dot.** A dot on the planet icon shows when a request is waiting, or when a friend has added you to a group you haven't opened.
- **Unfriending.** "✓ Friends" on a profile offers "Remove friend" in a confirm sheet.

## Groups

- Anyone can create a group or join one, and a person can be in several.
- **Adding friends** (Lewis, 2 January 2027; `src/features/groups/`). Any member can add their own friends, who are in straight away, with nothing to accept. There's no limit on a group's size.
  - **Where.** "Invite people" on the group's page has "Add friends" above the code and QR code, which work as before. Creating a group opens its page with the list already up (`?add=1`, tidied from the address at once); closing it skips it.
  - **The list** has your friends who aren't in yet, A to Z, with a search box when there are more than 10. You tick several, then "Add". Someone who's turned it off is greyed out with "Send them the code instead".
  - **"Friends can add me to groups"** (Settings, Groups) is on by default. Turned off, you only join with a code. It's the preference `friendsCanAddToGroups`.
  - **Coming back.** Any member can add back a friend who left or was removed.
  - **The person added** gets a notification (see `notifications.md`), a "New" tag on the group in People, and the dot, until they open the group. Joining with a code gives none of these.
  - **Who added whom** is only in the notification.
- Each group gets its own colour, assigned automatically. Its tag shows on Feed posts.
- The creator can remove members and replace the code.
- Leaving: if the creator leaves, the longest-standing member takes over. When the last member leaves, the group is deleted.
- Groups have no chat or messaging (out of scope).

## Who's locked in

Friends and group-mates can see who has picked a song for the upcoming reveal, but never which song. Strangers can't see it. The code is in `src/features/lock-ins/`, and the data comes only from the `group_lock_ins` and `friend_lock_ins` database functions (see the database rules). The pick reminders also name friends who've picked (see "The pick reminders" in `notifications.md`).

- **The group's page** has "7/12 locked in" at the top (members who've picked, out of everyone), with a slim bar in the group's colour.
- **Its member list** has a softly glowing jade ring around the photo of each member who's picked. Everyone else looks as usual.
- **People** has the same ring around each friend who's picked, in "Your friends".
- **Home** has one line under the stereo, about your friends only (not group-mates who aren't friends), with the number in the rings' jade (bolder and a little larger) and other key words in lilac (`src/features/lock-ins/friends-line.tsx`):
  - "3 of your friends have locked in their song of the week!" ("1 of your friends has…"), or "All 5 of your friends have…" when everyone has. It opens People.
  - None yet, and you haven't picked: "The airwaves are quiet… be the first of your friends to lock in!", which opens the song picker.
  - None yet, but you have: "You’re first on air! None of your friends have locked in yet."
  - Nothing at all for someone with no friends.
- **What changes it.**
  - Changing your song keeps you locked in, and removing your pick undoes it.
  - Each reveal starts again from nobody, because nobody has a pick for the next one yet.
- **Updating.** It updates when the page loads and when you pull down to refresh. There's no live updating.
- **If it can't be worked out,** the count, rings and Home line quietly stay away.

## The owner account

- Lewis's account is the owner (`app_settings.owner_id`, set with `npm run owner`).
- While `auto_friend_owner` is on, everyone who signs up becomes Lewis's friend only, not anyone else's.
- Lewis can turn the switch off without any code change.

## Sign-up

- **Fields.** Display name (up to 30 characters), email and password (at least 8). No code is needed.
- **One account per email,** whatever the capitals.
- **Unique names.** No two confirmed accounts have the same name, ignoring case ("Ben" and "ben" clash; accents count, so "Zoë" and "Zoe" don't). Sign-up, `/welcome` and Settings say "That name’s already taken. Please choose another." A new Google account is unconfirmed until `/welcome`: its name isn't reserved, it's not in search, and it can't send or receive friend requests, be anyone's friend or be in a group.
- **Server or Google only.** Email accounts are created only by the server (`signUp`, marked `app_metadata.created_by = "radia-server"`). Supabase's "Allow new users to sign up" is on for Google, and the `before_user_created` auth hook refuses every other new account. Email confirmation stays off. The only email Radia sends is the password reset (below).
- **Google.** "Continue with Google" (`src/features/auth/google-button.tsx`) is on log-in and sign-up, hidden in apps' built-in browsers (Google refuses logins there). Supabase sends people back to `/auth/callback`:
  - a new Google account confirms its name on `/welcome` (the proxy sends it there until `app_metadata.name_confirmed` is set). Its invite comes along as `/welcome?invite=CODE` (and in a day-long cookie, cleared on confirming or cancelling), and it's connected only once it has confirmed. Until then it's hidden (see "Unique names"). "Cancel" on `/welcome` deletes the account (`cancelSignUp`), and `purge_unconfirmed_accounts` deletes any left unconfirmed for 24 hours (hourly Cron);
  - an email account linked to Google for the first time (Supabase links the same email automatically) has its password replaced with one nobody knows and its other logins signed out (`app_metadata.google_linked`), so it logs in only with Google;
  - anything that fails goes to `/login?error=google`.
  - Google-only accounts can't set a password.
- **Forgotten passwords.** "Forgot your password?" on log-in opens `/forgot-password` (logged out only). `requestPasswordReset` asks `password_reset_allowed` (secret key only) whether the address is an email-and-password account not linked to Google, and only then has Supabase send its recovery email. It always answers with the same message, so it never says who has an account.
  - The email is `supabase/templates/recovery.html` (Mauve dusk, inline styles), sent through Brevo, as Supabase's own sender only emails the Supabase team. The hosted projects don't read the file: it's pasted into each dashboard. Setup is in `docs/password-reset-email.md`.
  - Its link goes to `/reset-password?token_hash=…&type=recovery` on the site that asked, which opens logged in or out. Opening it uses nothing up (email apps scan links). `setNewPassword` checks the link (`verifyOtp`), sets the password, logs out every other device and goes Home. If anything fails after the check, that login ends again. It works once, for an hour.
- **In the Home Screen app,** log-in says "Welcome to the Radia app! Log in once more to finish setting up."
- **In an app's built-in browser,** login, sign-up and the invite pages say to open Radia in Safari (or Chrome on Android), with "Copy link".
