// The line under the prompt, before you've answered, naming who among your
// people has answered (earliest answer first), never what they chose:
//   "Be the first to answer."
//   "Alex has answered. Answer to see their pick."
//   "Alex and Sam have answered. Answer to see their picks."
//   "Alex, Sam and Riley have answered. Answer to see their picks."
//   "Alex, Sam and 4 others have answered. Answer to see their picks."
// Names are used exactly as they're written in Radia.
export function answerersLine(names: string[]): string {
  if (names.length === 0) return "Be the first to answer.";
  if (names.length === 1) return `${names[0]} has answered. Answer to see their pick.`;
  return `${who(names)} have answered. Answer to see their picks.`;
}

// Two or three people by name; beyond that, the first two and how many more.
function who(names: string[]): string {
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} others`;
}
