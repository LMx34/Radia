"use client";

import type { ReactNode } from "react";

// Stub for /feature golden-record: replaced by the implementation.
export function GoldenRecordChoice({
  current,
  children,
}: {
  current: { pickId: string; author: string } | null;
  children: ReactNode;
}) {
  void current;
  return <>{children}</>;
}
