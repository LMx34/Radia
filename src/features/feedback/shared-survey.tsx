"use client";

import { createContext, useContext, type ReactNode } from "react";
import { useFeedbackSheet, type FeedbackSheet } from "./sheet";

const Shared = createContext<FeedbackSheet | null>(null);

// One survey for everything inside that opens it. On the Feed, that's the ask
// and "Leave feedback", so words typed in one are still there in the other.
export function SharedFeedbackSurvey({ children }: { children: ReactNode }) {
  const survey = useFeedbackSheet();
  return (
    <Shared value={survey}>
      {children}
      {survey.sheet}
    </Shared>
  );
}

// The shared survey, or one of its own (with its `sheet` to show) outside one.
export function useFeedbackSurvey(): FeedbackSheet {
  const own = useFeedbackSheet();
  const shared = useContext(Shared);
  return shared ? { ...shared, sheet: null } : own;
}
