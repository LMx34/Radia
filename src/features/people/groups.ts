// Groups: a name of up to 30 characters, and a colour each. The database
// picks the colour when a group is made, from this list.
export const MAX_GROUP_NAME_LENGTH = 30;

// Each colour stands out on Radia's deep violet background.
export const GROUP_COLOURS = {
  coral: "#ff8a80",
  tangerine: "#ffab5e",
  amber: "#ffd166",
  lime: "#b8f066",
  mint: "#5eead4",
  sky: "#67c7ff",
  blue: "#93a8ff",
  pink: "#ff8fd8",
} as const;

export function colourOf(colour: string): string {
  // Only the listed colours (not "toString" and the like, which every object has).
  return Object.hasOwn(GROUP_COLOURS, colour) ? GROUP_COLOURS[colour as keyof typeof GROUP_COLOURS] : GROUP_COLOURS.blue;
}

export type GroupSummary = { id: string; name: string; colour: string };
