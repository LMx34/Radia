import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/buttons";
import { PopUp, PopUpTitle } from "@/components/pop-up";

// "How’s Radia going for you?": asks for feedback, over the Feed. Esc and the
// phone's back gesture mean "Maybe later".
export function FeedbackAsk({ onGive, onLater }: { onGive: () => void; onLater: () => void }) {
  return (
    <PopUp onClose={onLater}>
      <SpeechBubble />
      <PopUpTitle className="mt-6">How’s Radia going for you?</PopUpTitle>
      <p className="mt-2 text-center text-balance text-text-2">
        Tell us what you love, what’s annoying and what you’d add. It’s five quick questions, and you can skip any of them.
      </p>
      <div className="mt-6 flex flex-col gap-2.5">
        <button type="button" onClick={onGive} className={PRIMARY_BUTTON}>
          Give feedback
        </button>
        <button type="button" onClick={onLater} className={SECONDARY_BUTTON}>
          Maybe later
        </button>
      </div>
    </PopUp>
  );
}

// Sound bars, as [x, height], in a speech bubble.
const BARS = [[56, 22], [74, 46], [92, 68], [110, 38], [128, 56], [146, 26]] as const;

function SpeechBubble() {
  return (
    <svg
      viewBox="0 0 200 172"
      aria-hidden="true"
      className="mx-auto block h-[132px] max-h-[24dvh] drop-shadow-[0_0_26px_color-mix(in_srgb,var(--color-lilac)_35%,transparent)]"
    >
      <path
        d="M44 8h112a32 32 0 0 1 32 32v64a32 32 0 0 1-32 32H96l-34 28v-28H44a32 32 0 0 1-32-32V40A32 32 0 0 1 44 8z"
        fill="var(--color-surface-raised)"
        stroke="var(--color-lilac)"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      {BARS.map(([x, height]) => (
        <rect key={x} x={x - 5} y={72 - height / 2} width="10" height={height} rx="5" fill="var(--color-lilac)" />
      ))}
    </svg>
  );
}
