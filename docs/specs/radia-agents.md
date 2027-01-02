# Master spec: Radia Agents

The plan for the whole feature, built as three `/feature` runs, each with its own branch, detailed spec (`.claude/tdd/<run>/spec.md`, git-ignored) and pull request.

## Goal

An assistant for Radia's admins, inside the admin centre. It answers questions about how Radia is used, knows what has shipped, helps plan features, and writes the weekly report, which admins can read and ask about. It should cost as little as possible to run.

## Decisions (agreed with Ben, 2 January 2027)

| Question | Decision |
|---|---|
| What Claude's API is sent about users | **Anonymous only.** Counts, dates and anonymous IDs. Never names, emails, songs, captions, comments or the feedback survey's written answers. |
| Models | **Claude Sonnet 5.6** for chat, **Claude Opus 5.6** for the weekly report. |
| How it reaches data | **Built-in tools** that run in the app, behind the admin check. No MCP server for now, but the tools are kept apart from the chat so one could be added. |
| Analytics | **Set figures** (the dashboard's own) plus **read-only SQL** on the `reporting` views only. |
| Report time | **Monday 1:30pm Brisbane**, when Sunday's reveal is 24 hours old. |
| Report delivery | **A page, and a push notification to admins.** No email. Published straight away, after automatic checks. |
| Earlier reports | **Imported** by a one-off script. Their contents never go in the repo. |
| Recommendations | The report looks for matching pull requests, and admins can mark each one **Done** or **Dropped** with a note. |
| Spending limit | **US$10 a month**, with the reports' share set aside first. |
| Chats | **Every admin can read and reply to every chat.** Only the person who started one can delete it. Deleted after **90 days** without a message. |
| Feature planning | **A saved plan with a Copy button**, ready for `/feature`. The agent never writes to GitHub. |
| GitHub history | **Merged and open pull requests**, kept in Supabase. Updated nightly, just before the report, and by "Sync now". |
| Product knowledge | **A short product guide** in the repo, sent with every chat. |
| Layout | **One "Radia Agents" tab** with Chat, Reports and Plans. Each report has "Ask about this report". |
| Previews and tests | **Fake replies, no paid calls.** A separate key with a small limit can be used on your own computer. |

## Run 1: data and spending (`radia-agents-data`)

The pull request history and its sync, the agent's tools, the spending limit, and a first "Radia Agents" tab showing both. No Claude calls yet.

## Run 2: chat and plans (`radia-agents-chat`)

Shared chats with streamed answers, the product guide, saved plans, and the 90-day clean-up. The first run that needs the Claude API key.

**As built:**

- **The pages** are Chat (`/admin/agents`), Plans and "Data and spending", under the one tab. The code is in `src/features/agents/`: `answer.ts` runs an answer, and only `claude.ts` calls Claude.
- **What Claude is told** is in `instructions.ts` (how to behave) and `guide.ts` (what Radia is). **Keep the guide true when Radia changes.** Both go with every call, so nothing in them may change by itself, such as a date.
- **The limits** are in `limits.ts`: 10 rounds of look-ups and 4 minutes a question, and 60,000 tokens a chat.
- **Setting it up.** The live site needs `ANTHROPIC_API_KEY` in Vercel, for Production only, from a Claude Console workspace with its own US$10 monthly limit. Without it, the chat says it isn't set up yet. Previews always give test replies, and so does your own computer without a key.
- **A call that breaks off part-way** never says what it cost, so everything set aside for it counts towards the month.

## Run 3: weekly reports (`radia-agents-reports`)

The Monday report, its page and notification, recommendations and their follow-up, "Ask about this report", and importing the earlier ones. Vercel stops a server run at 5 minutes, so the report must be able to continue in steps.

**As built:**

- **The pages** are `/admin/agents/reports` and `/admin/agents/reports/<the reveal's date>`. The code is in `src/features/agents/reports/`: `write.ts` writes a report, `figures.ts` works out its figures, and `shape.ts` holds its parts and the checks it must pass.
- **When.** The timer calls `/api/agents/report` every 10 minutes on Mondays from 1:30pm to 3:30pm Brisbane. Once the report is out, the later calls do nothing. Admins can also press "Write it now", or "Try again" if it failed or stopped part-way.
- **The figures are the app's, not Claude's.** They come from the dashboard's own database functions, and are saved before Claude is asked anything. Claude writes the words, and can look things up with the chat's tools (but can't save a plan).
- **It continues in steps.** Every step is saved as it's done, and the next call carries on with the same messages. No call to Claude starts after 3 minutes.
- **Its limits** are 12 rounds of look-ups and 40 US cents. Past either, it's told to write with what it has. The report goes over by the writing itself, and never past the month's limit.
- **The checks:** every part is there, each suggested action has a measure with a number and a check date after today, every percentage given with its count adds up, and there are no anonymous IDs. If a check fails, Claude is asked to correct it once. Three failed tries and the report is marked as failed. Pressing "Try again" gives it three more.
- **Recommendations** are followed up in every report up to the first one written on or after their check date, unless they were dropped. Claude sees the admins' notes, but never who wrote them.
- **Earlier reports** are put in with `agent_import_report`, from a file kept outside the repository.
- **Previews and computers without a key** write a test report: real figures, made-up words, no notification.

## Keeping the cost down

- Pull requests are searched as a short list first, and one is opened in full only when it's needed.
- The instructions, guide and tools stay identical from call to call, so Claude's prompt caching applies.
- Every tool's answer has a size limit.
- Syncing and searching use no Claude calls.
- Every call's greatest possible cost is set aside before it's made, and replaced by the real cost after.
