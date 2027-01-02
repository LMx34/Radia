// A question in a chat with its answer, as the page shows them.
export type Turn = {
  question: string;
  askedBy: string | null; // null once their account is gone
  answer: string;
  cents: number;
  finished: boolean;
};

export const describeCost = (cents: number) => {
  const amount = Number(cents.toFixed(2));
  return `Cost ${amount} US cent${amount === 1 ? "" : "s"}`;
};
