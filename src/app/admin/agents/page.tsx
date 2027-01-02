import { Suspense } from "react";
import Link from "next/link";
import { requireAdmin } from "@/features/admin/access";
import { isDay } from "@/features/admin/dates";
import { loadOrNull } from "@/features/admin/load-or-null";
import { describeMixMoment } from "@/features/admin/mix-schedule";
import { EmptyPanel, LoadFailed, LoadingBlock, PageHeader, RAISED_CARD } from "@/features/admin/ui";
import { Chat } from "@/features/agents/chat";
import { loadChat, loadChats, type ChatSummary } from "@/features/agents/chats";
import { DeleteButton } from "@/features/agents/delete-button";
import { MAX_TITLE } from "@/features/agents/limits";
import { titleOf } from "@/features/agents/messages";

// Radia Agents' chat (admins only, checked here and in the layout): everyone's
// chats, and the open one (?chat=<id>) or a new one, which can be about a
// weekly report (?report=<its reveal's date>). The plan is
// docs/specs/radia-agents.md.
type Search = Promise<{ chat?: string | string[]; report?: string | string[] }>;

export default function AdminAgentsPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <ChatContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ChatContent({ searchParams }: { searchParams: Search }) {
  const user = await requireAdmin();
  const { chat: given, report } = await searchParams;
  const id = typeof given === "string" ? given : null;
  const reportDate = id === null && typeof report === "string" && isDay(report) ? report : undefined;
  const [chats, open] = await Promise.all([
    loadOrNull(loadChats),
    // (Its own result is null when there's no such chat.)
    id === null ? null : loadOrNull(async () => ({ turns: await loadChat(id) })),
  ]);
  const summary = chats?.find((chat) => chat.id === id);

  return (
    <div className="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
      {/* On a phone, the list is under a new chat, and hidden while one is open. */}
      <aside className={`order-last lg:order-first ${id === null ? "" : "hidden lg:block"}`}>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold">Everyone’s chats</h2>
          <NewChat />
        </div>
        {chats ? <ChatList chats={chats} openId={id} /> : <LoadFailed what="the chats" />}
      </aside>

      <section className="min-w-0 max-w-3xl">
        {id === null ? (
          <PageHeader title="Radia Agents" />
        ) : (
          <>
            <div className="mb-4 flex justify-between gap-3 lg:hidden">
              <Link href="/admin/agents" className="flex min-h-10 items-center text-sm font-medium text-admin-accent focus-visible:outline-2 focus-visible:outline-admin-accent">
                ← All chats
              </Link>
            </div>
            {/* (A chat that isn't among the latest 100 has no summary.) */}
            {open?.turns && (
              <PageHeader title={summary?.title ?? titleOf(open.turns[0]?.question ?? "Chat", MAX_TITLE)}>
                {summary?.startedBy === user.id && <DeleteButton what="chat" id={id} />}
              </PageHeader>
            )}
          </>
        )}
        {/* In one place for a new chat and an open one, so a new one that has
            just been saved stays as it is (see Chat). */}
        {id !== null && !open ? (
          <LoadFailed what="this chat" />
        ) : id !== null && !open?.turns ? (
          <EmptyPanel>This chat can’t be found. It may have been deleted.</EmptyPanel>
        ) : (
          <Chat chatId={id} reportDate={reportDate} turns={open?.turns ?? []} answering={summary?.answering ?? false} me={user.displayName} />
        )}
      </section>
    </div>
  );
}

const NewChat = () => (
  <Link
    href="/admin/agents"
    className="flex min-h-10 items-center rounded-md border border-admin-border bg-admin-raised px-4 text-sm font-semibold transition hover:border-admin-axis focus-visible:outline-2 focus-visible:outline-admin-accent"
  >
    New chat
  </Link>
);

function ChatList({ chats, openId }: { chats: ChatSummary[]; openId: string | null }) {
  if (chats.length === 0) return <p className="text-sm text-admin-text-2">No chats yet. Every admin can see and reply to the ones you start.</p>;
  return (
    <ul className={`divide-y divide-admin-border overflow-hidden ${RAISED_CARD}`}>
      {chats.map(({ id, title, startedByName, lastMessageAt, answering }) => (
        <li key={id}>
          <Link
            href={`/admin/agents?chat=${id}`}
            aria-current={id === openId ? "page" : undefined}
            className={`block px-4 py-3 transition hover:bg-admin-raised focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-admin-accent ${id === openId ? "bg-admin-raised" : ""}`}
          >
            <span className="line-clamp-2 text-sm font-medium break-words">{title}</span>
            <span className="mt-0.5 block text-xs text-admin-text-2">
              {`${startedByName ?? "Someone"} · ${answering ? "Answering…" : describeMixMoment(lastMessageAt)}`}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
