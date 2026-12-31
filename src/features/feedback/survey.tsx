"use client";

import { useId } from "react";
import { PRIMARY_BUTTON } from "@/components/buttons";
import { FormError, INPUT_CLASS } from "@/components/form-parts";
import { typedLimit } from "@/lib/text-length";
import { hasAnswer, MAX_FEEDBACK_LENGTH, RATING_QUESTIONS, TEXT_QUESTIONS, type FeedbackAnswers } from "./rules";

// The feedback survey: three ratings and two text boxes, all optional, though
// it can't be sent until one is answered.
export function Survey({
  answers,
  onChange,
  onSend,
  sending,
  error,
}: {
  answers: FeedbackAnswers;
  onChange: (answers: FeedbackAnswers) => void;
  onSend: () => void;
  sending: boolean;
  error?: string;
}) {
  const id = useId();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSend();
      }}
      className="flex flex-col gap-6 pt-2"
    >
      <p className="text-sm text-text-muted">
        Answer as many as you like. Your answers go to the people who run Radia, with your name.
      </p>
      {RATING_QUESTIONS.map(({ key, ...scale }) => (
        <Rating
          key={key}
          {...scale}
          chosen={answers[key]}
          disabled={sending}
          onChoose={(rating) => onChange({ ...answers, [key]: rating })}
        />
      ))}
      {TEXT_QUESTIONS.map(({ key, question }) => (
        <div key={key} className="flex flex-col gap-2">
          <label htmlFor={`${id}-${key}`} className="font-medium">
            {question}
          </label>
          <textarea
            id={`${id}-${key}`}
            rows={3}
            value={answers[key]}
            maxLength={typedLimit(MAX_FEEDBACK_LENGTH)}
            disabled={sending}
            onChange={(event) => onChange({ ...answers, [key]: event.target.value })}
            className={`resize-none ${INPUT_CLASS}`}
          />
        </div>
      ))}
      <div className="flex flex-col gap-2">
        <FormError message={error} />
        <button type="submit" disabled={sending || !hasAnswer(answers)} className={PRIMARY_BUTTON}>
          {sending ? "Sending…" : "Send feedback"}
        </button>
      </div>
    </form>
  );
}

// A question answered with a number. Tapping the chosen one again clears it.
// 0 to 10 takes two rows, so each number is big enough to tap on a phone.
function Rating({
  question,
  from,
  to,
  low,
  high,
  chosen,
  disabled,
  onChoose,
}: {
  question: string;
  from: number;
  to: number;
  low: string;
  high: string;
  chosen: number | null;
  disabled: boolean;
  onChoose: (rating: number | null) => void;
}) {
  const id = useId();
  const numbers = Array.from({ length: to - from + 1 }, (_, index) => from + index);
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-2">
      <p id={id} className="font-medium">
        {question}
      </p>
      <div className={`grid gap-1.5 ${numbers.length > 5 ? "grid-cols-6" : "grid-cols-5"}`}>
        {numbers.map((number) => (
          <button
            key={number}
            type="button"
            aria-pressed={number === chosen}
            disabled={disabled}
            onClick={() => onChoose(number === chosen ? null : number)}
            className={`min-h-11 rounded-[14px] border font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lilac ${
              number === chosen
                ? "border-lilac bg-lilac text-on-lilac"
                : "border-line-strong text-text hover:border-focus hover:bg-surface-raised"
            }`}
          >
            {number}
          </button>
        ))}
      </div>
      <p className="flex justify-between text-xs text-text-muted">
        <span>{`${from} · ${low}`}</span>
        <span>{`${to} · ${high}`}</span>
      </p>
    </div>
  );
}
