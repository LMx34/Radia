"use client";

import { useState, type ReactNode } from "react";
import { REVEAL_SCHEDULE } from "@/config";
import { PrimaryButton, StepLead, StepTitle } from "@/features/first-run/parts";
import { AnswerArt, FeedArt, MixArt, PickArt } from "@/features/first-run/walkthrough-art";
import { CornerButton, FullScreenWindow } from "@/features/first-run/window";
import { describeClock, weeklyTimesAround } from "@/features/reveal/weekly-time";

// The walkthrough: four cards on how Radia works, one at a time. "Skip" and
// the last card's button both leave it. `replay` is seeing it again from
// Settings, where nothing follows, so the last button says "Done".
export function Walkthrough({ replay, onLeave }: { replay: boolean; onLeave: () => void }) {
  const [index, setIndex] = useState(0);
  const [cards] = useState(() => makeCards(revealTime()));
  const { title, text, art } = cards[index];
  const last = index === cards.length - 1;
  const back = () => setIndex(index - 1);

  return (
    <FullScreenWindow
      kind="walkthrough"
      screen={index}
      corner={<CornerButton onClick={onLeave}>Skip</CornerButton>}
      onBack={index > 0 ? back : onLeave}
    >
      <div key={index} data-walkthrough-card={index + 1} className="motion-safe:animate-rise-in">
        <div
          aria-hidden="true"
          className="mt-3 flex h-[340px] flex-col justify-center overflow-hidden rounded-[24px] border border-line bg-bg px-5 select-none"
        >
          {art}
        </div>
        <StepTitle>{title}</StepTitle>
        <StepLead>{text}</StepLead>
      </div>
      <div className="mt-auto flex flex-col gap-2 pt-6">
        <div className="mb-2 flex items-center justify-center gap-3">
          <span aria-hidden="true" className="flex gap-1.5">
            {cards.map((card, at) => (
              <span key={card.title} className={`h-1.5 rounded-full ${at === index ? "w-5 bg-lilac" : "w-1.5 bg-line-strong"}`} />
            ))}
          </span>
          <span className="text-xs text-text-muted">{`${index + 1} of ${cards.length}`}</span>
        </div>
        <PrimaryButton onClick={last ? onLeave : () => setIndex(index + 1)}>{last && replay ? "Done" : "Next"}</PrimaryButton>
        {/* Its room is kept on the first card, so "Next" never moves. */}
        <div className="flex h-11 justify-center">
          {index > 0 && (
            <button
              type="button"
              onClick={back}
              className="min-h-11 rounded-full px-6 text-sm font-medium text-text-muted underline-offset-4 transition hover:text-lilac-hover hover:underline"
            >
              Back
            </button>
          )}
        </div>
      </div>
    </FullScreenWindow>
  );
}

// "Sunday at 1pm", from the real schedule in src/config.ts.
function revealTime(): string {
  const { next } = weeklyTimesAround(Date.now(), REVEAL_SCHEDULE);
  return `${REVEAL_SCHEDULE.day} at ${describeClock(next, REVEAL_SCHEDULE.timeZone)}`;
}

function makeCards(reveal: string): { title: string; text: string; art: ReactNode }[] {
  return [
    {
      title: "One song a week",
      text: "Pick the one song you want your friends to hear. Tap the stereo on Home, search, play a preview, then save. You can change it until the reveal.",
      art: <PickArt />,
    },
    {
      title: "Everyone’s songs, all at once",
      text: `Every ${reveal}, your friends’ songs land in the Feed together. They stay all week, so play them, like them and talk about them.`,
      art: <FeedArt />,
    },
    {
      title: "The Midweek Mix",
      text: "A new prompt every Tuesday, such as “A song for driving home at 2am”. Everyone answers with one song by Friday night.",
      art: <MixArt />,
    },
    {
      title: "How to answer the mix",
      text: "Tap the CD at the top of Home to hear what your friends chose. When you’re ready, tap “Add yours”, choose a song and submit it. That one’s final.",
      art: <AnswerArt />,
    },
  ];
}
