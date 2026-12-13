// The Midweek Mix's story bar at the top of the Feed: the pure part. Who is
// on it and in what order, what "Your mix" is, and where each CD leads.
// Nothing here imports anything, so it can run anywhere.

// One of your people who has answered the current prompt. `answerId` is
// null while you can't see the answers yet (it's open and you haven't
// answered): then only who has answered is known, never what.
export type BarPerson = {
  userId: string;
  name: string;
  photo: string | null;
  answerId: string | null;
  viewed: boolean; // you've been shown their answer in the stories
};

// The first CD, "Your mix":
// - "answer": it's open and you haven't answered (a dashed outline with a
//   "+"), which opens answering;
// - "yours": you've answered (your CD), which opens the stories at yours;
// - "missed": it has closed and you didn't answer (an empty silver CD),
//   which opens the rack.
export type YourMix = "answer" | "yours" | "missed";

export function yourMix(open: boolean, answered: boolean): YourMix {
  if (answered) return "yours";
  return open ? "answer" : "missed";
}

// Everyone after "Your mix": the ones you haven't viewed first, then the
// ones you have, each group earliest answer first. `people` come earliest
// answer first already.
export function orderBar(people: BarPerson[]): BarPerson[] {
  return [...people.filter((person) => !person.viewed), ...people.filter((person) => person.viewed)];
}

// The pop-out's address, opened at one person's answer in the stories
// (`/mix?person=<their user ID>`), or as it opens by itself (`/mix`).
export const PERSON_PARAM = "person";

export function mixHref(person?: string): string {
  return person ? `/mix?${PERSON_PARAM}=${encodeURIComponent(person)}` : "/mix";
}

// Where tapping someone on the bar leads: answering while it's open and you
// haven't answered, otherwise the stories at their answer.
export function personHref(userId: string, open: boolean, answered: boolean): string {
  return open && !answered ? mixHref() : mixHref(userId);
}

// Where "Your mix" leads: the stories at your answer once you've answered,
// otherwise the pop-out as it opens by itself (answering while it's open,
// the rack once it has closed).
export function yourMixHref(you: string, mix: YourMix): string {
  return mix === "yours" ? mixHref(you) : mixHref();
}

// The person a pop-out address opens the stories at, if any: the value of
// ?person= as the page is given it (a list if it's there twice: the first).
export function personParam(value: string | string[] | undefined): string | null {
  const first = Array.isArray(value) ? value[0] : value;
  return first ? first : null;
}
