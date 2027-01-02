"use client";

import { SECONDARY_BUTTON } from "@/components/buttons";
import { useFeedbackSurvey } from "./shared-survey";

const LOOKS = {
  // Home and the Feed: a small, quiet pill with a thin dusky red outline, used
  // for nothing else. In the middle of Home, and smaller beside the Feed's title.
  prompt:
    "flex min-h-11 w-fit items-center justify-center self-center rounded-full border border-feedback-line px-5 text-center text-sm font-medium text-text-muted transition hover:bg-surface-raised hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac",
  settings: `${SECONDARY_BUTTON} w-full`,
};

// "Leave feedback", and the survey it opens in a slide-up sheet.
export function FeedbackButton({ look }: { look: "prompt" | "settings" }) {
  const survey = useFeedbackSurvey();
  return (
    <>
      <button type="button" onClick={survey.open} className={LOOKS[look]}>
        Leave feedback
      </button>
      {survey.sheet}
    </>
  );
}
