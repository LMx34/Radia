import { Fragment, type ReactNode, type Ref } from "react";
import { REVEAL_SCHEDULE } from "@/config";
import { describeAgo } from "@/features/reveal/weekly-time";
import { threadComments } from "@/lib/comment-threads";
import { RepliesList, ViewRepliesButton } from "./replies";
import type { Comment } from "./types";
import type { OpenThreads } from "./use-comments";

// Every comment, oldest first, each with its replies under it once "View N
// replies" is tapped. `children` draws one comment or reply, as posts and the
// mix each have their own look; `indent` lines the replies up with its words.
export function CommentThreads<C extends Comment>({
  comments,
  threads,
  indent,
  className,
  ref,
  children,
}: {
  comments: C[];
  threads: OpenThreads;
  indent: string;
  className: string;
  ref?: Ref<HTMLUListElement>;
  children: (comment: C) => ReactNode;
}) {
  return (
    <ul ref={ref} data-comments className={className}>
      {threadComments(comments).map(({ comment, replies }) => {
        const open = threads.isOpen(comment.id);
        return (
          <li key={comment.id} data-thread>
            {children(comment)}
            {replies.length > 0 && (
              <div className={indent}>
                <ViewRepliesButton count={replies.length} open={open} onToggle={() => threads.toggle(comment.id)} />
                {open && (
                  <RepliesList to={comment.name ?? "Someone"}>
                    {replies.map((reply) => (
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
