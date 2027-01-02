# Setting up to work on Radia

Welcome! Radia is a "song of the week" app for friends. `CLAUDE.md` is the brief: how the app works, and the rules your Claude Code follows. The detail for each area is in `.claude/rules/`. This page gets your computer ready.

## 1. Install the tools

You need Git, Node.js (the LTS version, 24 or newer), VS Code with the Claude Code extension, and the GitHub CLI.

**Windows**

1. **Git:** install it from https://git-scm.com/download/win and keep the default options. It includes Git Bash, a terminal that the commands below work in.
2. **Node.js LTS:** install it from https://nodejs.org.
3. **VS Code:** install it from https://code.visualstudio.com.
4. **The Claude Code extension:** in VS Code, open Extensions (Ctrl+Shift+X), search for "Claude Code" (by Anthropic), install it, then sign in.
5. **The GitHub CLI:** install it from https://cli.github.com.
6. **Edge:** it comes with Windows.

**Mac**

1. **Git:** in Terminal, run `xcode-select --install`. If you use Homebrew, `brew install git` works too.
2. **Node.js LTS:** install it from https://nodejs.org.
3. **VS Code:** install it from https://code.visualstudio.com, then add the Claude Code extension as above (Cmd+Shift+X) and sign in.
4. **The GitHub CLI:** run `brew install gh`, or download it from https://cli.github.com.
5. **A browser for the tests:** Microsoft Edge or Google Chrome.

To check everything installed, run these in a new terminal. They should print version numbers, with Node 24 or newer:

```
git --version
node -v
gh --version
```

## 2. Join the repository and download it

1. Accept the invitation from Lewis. It's in your email, or at https://github.com/LMx34/Radia/invitations.
2. Sign in to GitHub on your computer, so Git can push your branches. Run `gh auth login` and choose: GitHub.com, then HTTPS, then "Login with a web browser".
3. Set the name on your commits. To keep your email address private, use the "noreply" address shown at https://github.com/settings/emails:

   ```
   git config --global user.name "Your Name"
   git config --global user.email "your-noreply-address@users.noreply.github.com"
   ```

4. Download the code and install what it needs:

   ```
   git clone https://github.com/LMx34/Radia.git
   cd Radia
   npm install
   ```

5. Open the `Radia` folder in VS Code (File → Open Folder).
6. Optional: copy `CLAUDE.local.example.md` to `CLAUDE.local.md` and tell your Claude Code about yourself (your experience, how you like to work). Git ignores it, so it stays on your computer.

## 3. The settings file

Radia needs one settings file, `.env.development.local`, in the `Radia` folder.

- It points at the **test** database, so nothing you do touches real people's accounts.
- A co-owner (Lewis, Ben or Sidd) sends you its contents privately. `.env.example` lists what's in it.
- Git ignores it, so it's never committed. Never share it, paste it into chats, or commit it.
- Without it, `npm run dev` and the tests stop with a message, rather than run against the live database.
- Collaborators never need the live settings (`.env.local`), so don't ask for them or use them. Only the co-owners, Lewis, Ben and Sidd, have them.

## 4. Run the app

```
npm run dev
```

Then open http://localhost:3000.

- Sign up with any name and email. It's the test database, and no emails are sent.
- You only see the songs of friends and group-mates, so add each other with your codes on the People page.
- **Test mode:** to try the Sunday reveal without waiting a week, run `DEV_REVEAL_EVERY_MINUTES=1 npm run dev` (in Git Bash on Windows, or Terminal on a Mac). A reveal then comes round every minute.

## 5. Run the checks

Run these before opening a pull request:

```
npm run lint
npx next build
npm run test:db          # only if you changed the database (needs Docker Desktop running)
```

- **Your Claude Code runs these for you through the test server** (`radia-tests`, in `.mcp.json`), which records each result so its agents don't run the same checks twice. The first time you open the project, Claude Code may ask whether to trust the project's MCP servers: approve `radia-tests`. `/mcp` shows whether it's connected.
- **Then run the code reviewer.** Ask your Claude Code to run the `code-reviewer` agent (`.claude/agents/code-review.md`) on your branch, fix what it finds, and mention its verdict in the pull request.
- **`test:db` uses a database on your own computer,** in Docker ([Docker Desktop](https://www.docker.com/products/docker-desktop/) is free). The first run downloads a few GB, and later ones take a minute or two. `npm run db:local -- stop` frees its memory.
- **Without Docker,** use `npm run test:db -- --shared`, which runs on the shared test project. It's slower, and two people running it at the same moment can trip each other up. If a check fails oddly, run it again, or mention it in the group chat.

## 6. How we work together (the short version)

The full rules are in `CLAUDE.md` under "Working together", and your Claude Code follows them.

- **Branches.** Never commit or push to `main`. For each task:
  1. pull the latest `main`;
  2. make a branch named `<your-name>/<task>`;
  3. work there and push it;
  4. open a pull request.
- **Merging.** Merging into `main` puts the change on the live site straight away.
  - Run `npm run gate` (and `npm run test:db` if the database changed) before opening the pull request.
  - You merge your own pull request once GitHub's checks are green. Your Claude Code asks you before it merges anything.
  - A pull request that changes the database is merged by a co-owner (Lewis, Ben or Sidd). Their Claude Code applies the migration to the live database once the checks pass on the test project.
- **Test only.** Use the test database only. No live keys, no `--live` commands. (The co-owners also use the live database, but only as `CLAUDE.md` describes.)
- **Database changes.**
  - Agree them in the group chat first, one person at a time.
  - Pull `main` before writing a migration.
  - Apply it to the test project only, and run the checks there. A co-owner applies it to the live database when they merge.
- **Pull requests.**
  - Keep them small and about one thing.
  - Run the checks and the `code-reviewer` agent first.
  - Explain in plain language what changed and how to try it.
  - Each one gets its own preview on Vercel, using the test database.
- **Keeping up.** If `main` has moved on, update your branch from `main`, sort out any conflicts and run the gate again before merging.
