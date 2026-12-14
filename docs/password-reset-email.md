# Password reset emails: one-off setup

Radia's "Forgot your password?" uses Supabase's own recovery email, with Radia's template (`supabase/templates/recovery.html`), sent through **Brevo**. Supabase's built-in sender only emails the Supabase team's own addresses, about 2 an hour, so it can't email friends. Brevo's free plan sends 300 emails a day.

Each Supabase project (test and live) needs these steps once. A co-owner does the live project, just before the pull request is merged.

## 1. Brevo (once, for both projects)

1. Create a free account at brevo.com.
2. **Senders, domains and dedicated IPs → Senders → Add a sender.** Name it "Radia" and use an address you can open (for example a new Gmail address just for Radia). Brevo emails it a link to verify it.
3. **SMTP and API → SMTP.** Note the **SMTP server** (`smtp-relay.brevo.com`), the **port** (`587`) and the **login** (an address ending `@smtp-brevo.com`).
4. On the same page, **Generate a new SMTP key**. Copy it straight into Supabase (step 2 below). Never commit it or paste it in the chat.

## 2. Each Supabase project

In the Supabase dashboard for the project:

1. **Authentication → Emails → SMTP Settings:** turn on **Enable custom SMTP** and fill in:
   - Sender email: the address verified in Brevo.
   - Sender name: `Radia`.
   - Host `smtp-relay.brevo.com`, port `587`, username the Brevo login, password the SMTP key.
2. **Authentication → Emails → Templates → Reset password** (Supabase lets you edit templates only once custom SMTP is on):
   - Subject: `Reset your Radia password`.
   - Body: paste the whole of `supabase/templates/recovery.html`.
   - Keep the two the same: when the file changes, paste it again in both projects.
3. **Authentication → URL Configuration → Redirect URLs:** add where the email's link may go.
   - Live: `https://radia-omega.vercel.app/reset-password`.
   - Test: `http://localhost:3000/reset-password`, and Radia's own previews only. Vercel names them `radia-git-<branch>-<team>.vercel.app`, so use the team's own ending, for example `https://radia-*-<team>.vercel.app/reset-password` (copy `<team>` from any preview's address).
   - **Never `https://*.vercel.app/…`.** Anyone can ask Supabase for a reset email directly, naming where its link goes. With a wildcard over every Vercel site, they could send a real reset email whose link hands the code to a site of their own, and take over the account. Every address on the list must be one only Radia's team controls.
   - Supabase only sends people back to these, so a forged address can't send the link elsewhere. An address that isn't on the list falls back to the project's Site URL, and the link won't work.
4. **Authentication → Rate Limits:** "Rate limit for sending emails" starts at 30 an hour across the whole project. That's plenty for now.

## 3. Try it (test project)

1. `npm run dev`, then go to the log-in page → **Forgot your password?**
2. Enter the email of a test email-and-password account whose inbox you can open. Use your own address for the account, never someone else's.
3. The email should arrive within a minute, in the Mauve dusk style. Tap **Choose a new password**, save a new one, and you should land on Home, logged in.
4. Try the link again: it should say it has expired or has already been used.

## How it works

- `/forgot-password` asks the database (`password_reset_allowed`, secret key only) whether the address belongs to an email-and-password account that isn't linked to Google. Only then does it ask Supabase to send the email. It always shows the same message, so nobody can use it to find out who has an account.
- The link goes to `/reset-password?token_hash=…&type=recovery` on the site that asked, so it works whichever browser or device opens it. Opening the page uses nothing up, because email apps open links to scan them. The link is checked (`verifyOtp`) only when the new password is saved.
- Saving sets the password, logs out every other device and goes Home. The link works once, for an hour.
