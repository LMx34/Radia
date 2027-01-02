import { Fragment, type ReactNode, type Ref } from "react";
import { REVEAL_SCHEDULE } from "@/config";
import { describeAgo } from "@/features/reveal/weekly-time";
import { threadComments } from "@/lib/comment-threads";
import { inOpenedOrder } from "./comment-order";
import { RepliesList, ViewRepliesButton } from "./replies";
import type { Comment } from "./types";
import type { OpenThreads } from "./use-comments";

// Every comment, in the order they were opened in (comment-order.ts), each with
// its replies under it, oldest first, once "View N replies" is tapped. `children` draws one comment or reply, as posts and the
// mix each have their own look; `indent` lines the replies up with its words.
export function CommentThreads<C extends Comment>({
  comments,
  opened,
  youId,
  threads,
  indent,
  className,
  ref,
  children,
}: {
  comments: C[];
  opened: readonly string[]; // mostLikedFirst(), when they were opened
  youId: string;
  threads: OpenThreads;
  indent: string;
  className: string;
  ref?: Ref<HTMLUListElement>;
  children: (comment: C) => ReactNode;
}) {
  const replies = new Map(threadComments(comments).map((thread) => [thread.comment.id, thread.replies]));
  return (
    <ul ref={ref} data-comments className={className}>
      {inOpenedOrder(comments, opened, youId).map((comment) => {
        const answers = replies.get(comment.id) ?? [];
        const open = threads.isOpen(comment.id);
        return (
          <li key={comment.id} data-thread>
            {children(comment)}
            {answers.length > 0 && (
              <div className={indent}>
                <ViewRepliesButton count={answers.length} open={open} onToggle={() => threads.toggle(comment.id)} />
                {open && (
                  <RepliesList to={comment.name ?? "Someone"}>
                    {answers.map((reply) => (
                      <Fragment key={reply.id}>{children(reply)}</Fragment>
                    ))}
                  </RepliesList>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// "2h ago", for a comment posted at `postedAt`. The page's clock can be a
// little behind a comment that's just been posted.
export function postedAgo(postedAt: number, now: number): string {
  return describeAgo(postedAt, Math.max(now, postedAt), REVEAL_SCHEDULE.timeZone);
}
