---
paths:
  - "src/app/(app)/people/**"
  - "src/app/(app)/groups/**"
  - "src/app/(app)/add/**"
  - "src/app/(app)/join/**"
  - "src/app/(auth)/**"
  - "src/features/auth/actions.ts"
  - "src/app/api/people/**"
  - "src/features/codes/codes.ts"
  - "src/features/people/friend-requests.ts"
  - "src/features/people/groups.ts"
  - "src/features/codes/qr-code.tsx"
  - "src/features/codes/share-link.tsx"
  - "src/features/people/shared-groups.ts"
  - "src/lib/auth*.ts"
  - "src/components/people-*.tsx"
  - "src/features/people/friend-buttons.tsx"
  - "src/components/code-*.tsx"
  - "src/features/people/group-tag.tsx"
  - "src/features/auth/signup-form.tsx"
  - "src/features/auth/login-form.tsx"
  - "src/features/auth/password-field.tsx"
  - "scripts/set-owner.mjs"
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

## The owner account

- Lewis's account is the owner (`app_settings.owner_id`, set with `npm run owner`).
- While `auto_friend_owner` is on, everyone who signs up becomes Lewis's friend only, not anyone else's.
- Lewis can turn the switch off without any code change.

## Sign-up

- **Fields.** Display name (up to 30 characters), email and password (at least 8). No code is needed.
- **One account per email,** whatever the capitals.
- **Server only.** Accounts are created only by the server. Supabase's public sign-up and email confirmation stay off, and no emails are sent (the free sender manages only 2 an hour).
- **In the Home Screen app,** log-in says "Welcome to the Radia app! Log in once more to finish setting up."
- **In an app's built-in browser,** login, sign-up and the invite pages say to open Radia in Safari (or Chrome on Android), with "Copy link".
