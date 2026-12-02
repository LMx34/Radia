// Text lengths counted the way the database counts them (char_length), so an
// emoji is one character rather than the two JavaScript's .length gives.
export function characterCount(text: string): number {
  return [...text].length;
}

// The browser's maxLength counts an emoji as two, so text boxes allow twice
// the real limit and the server checks the real one with characterCount().
export function typedLimit(limit: number): number {
  return limit * 2;
}
