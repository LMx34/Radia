"use client";

import { useEffect } from "react";
import { markGroupOpened } from "@/features/groups/actions";

// On a group you've just been added to: says you've opened it. Done from the
// browser, so a page loaded ahead of time doesn't count.
export function GroupOpened({ groupId }: { groupId: string }) {
  useEffect(() => {
    void markGroupOpened(groupId).catch(() => {});
  }, [groupId]);
  return null;
}
