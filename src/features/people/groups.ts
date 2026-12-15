// Groups: a name of up to 30 characters, and a colour each. The database
// picks the colour when a group is made, from this list.
export const MAX_GROUP_NAME_LENGTH = 30;

// Soft tones that sit with the Mauve dusk palette, each still easy to tell
// apart on the dark background. (The database stores only the name, so the
// shades can change here.)
export const GROUP_COLOURS = {
  coral: "#f2a7a0",
  tangerine: "#efbd8f",
  amber: "#e9d295",
  lime: "#c4dc9c",
  mint: "#a0d9ca",
  sky: "#9fcae6",
  blue: "#b3bbef",
  pink: "#eba8d0",
} as const;

export function colourOf(colour: string): string {
  // Only the listed colours (not "toString" and the like, which every object has).
  return Object.hasOwn(GROUP_COLOURS, colour) ? GROUP_COLOURS[colour as keyof typeof GROUP_COLOURS] : GROUP_COLOURS.blue;
}

// streak: the group's streak (weeks in a row every member picked), where it's known.
export type GroupSummary = { id: string; name: string; colour: string; streak?: number };
