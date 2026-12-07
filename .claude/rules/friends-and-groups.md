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

## Friend requests

- **Search.** On People, anyone can search everyone by name after typing at least 2 letters. It shows at most 10 results, with names and photos only.
- **Sending.** "Add friend" sends a request, from search results or from a group-mate's profile.
- **Answering.** Accepting makes you mutual friends. Declining just removes the request, and the sender isn't told.
- **Asking each other.** If two people ask each other, they become friends straight away.
- **The dot.** A dot on the planet icon shows when a request is waiting.
- **Unfriending.** "✓ Friends" on a profile offers "Remove friend" in a confirm sheet.

## Groups

- Anyone can create a group or join one, and a person can be in several.
- Each group gets its own colour, assigned automatically. Its tag shows on Feed posts.
- The creator can remove members and replace the code.
- Leaving: if the creator leaves, the longest-standing member takes over. When the last member leaves, the group is deleted.
- Groups have no chat or messaging (out of scope).

## Who's locked in

Friends and group-mates can see who has picked a song for the upcoming reveal, but never which song. Strangers can't see it. The code is in `src/features/lock-ins/`, and the data comes only from the `group_lock_ins` and `friend_lock_ins` database functions (see the database rules).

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
- **Server or Google only.** Email accounts are created only by the server (`signUp`, marked `app_metadata.created_by = "radia-server"`). Supabase's "Allow new users to sign up" is on for Google, and the `before_user_created` auth hook refuses every other new account. Email confirmation stays off, and no emails are sent (the free sender manages only 2 an hour).
- **Google.** "Continue with Google" (`src/features/auth/google-button.tsx`) is on log-in and sign-up, hidden in apps' built-in browsers (Google refuses logins there). Supabase sends people back to `/auth/callback`:
  - a new Google account is connected through its invite (`invite=CODE`), then confirms its name on `/welcome`; the proxy sends it there until `app_metadata.name_confirmed` is set;
  - an email account linked to Google for the first time (Supabase links the same email automatically) has its password replaced with one nobody knows and its other logins signed out (`app_metadata.google_linked`), so it logs in only with Google;
  - anything that fails goes to `/login?error=google`.
  - Google-only accounts can't set a password.
- **In the Home Screen app,** log-in says "Welcome to the Radia app! Log in once more to finish setting up."
- **In an app's built-in browser,** login, sign-up and the invite pages say to open Radia in Safari (or Chrome on Android), with "Copy link".
