// The Midweek Mix's story bar at the top of the Feed: the pure part. Who is
// on it and in what order, what "Your mix" is, and where each CD leads.
// Nothing here imports anything, so it can run anywhere.

// One of your people who has answered the current prompt.
export type BarPerson = {
  userId: string;
  name: string;
  photo: string | null;
  answerId: string;
  viewed: boolean; // you've been shown their answer in the stories
};

// The first CD, "Your mix":
// - "answer": it's open and you haven't answered (a dashed outline with a
//   "+"), which opens the song search;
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

// Where tapping someone on the bar leads: the stories at their answer,
// whether or not you've answered.
export function personHref(userId: string): string {
  return mixHref(userId);
}

// The pop-out's address, opened straight at the song search
// (`/mix?add=1`), for when you haven't answered yet.
export const ADD_PARAM = "add";

export function addHref(): string {
  return `/mix?${ADD_PARAM}=1`;
}

// Where "Your mix" leads: the stories at your answer once you've answered,
// the song search while it's open and you haven't, and the rack once it has
// closed.
export function yourMixHref(you: string, mix: YourMix): string {
  if (mix === "yours") return mixHref(you);
  return mix === "answer" ? addHref() : mixHref();
}

// The person a pop-out address opens the stories at, if any: the value of
// ?person= as the page is given it (a list if it's there twice: the first).
export function personParam(value: string | string[] | undefined): string | null {
  const first = Array.isArray(value) ? value[0] : value;
  return first ? first : null;
}

// Whether a pop-out address opens at the song search: only for ?add=1 (the
// first value, if it's there twice).
export function addParam(value: string | string[] | undefined): boolean {
  return (Array.isArray(value) ? value[0] : value) === "1";
}
