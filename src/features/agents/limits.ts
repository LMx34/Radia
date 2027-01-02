// What a question and its answer may use. Pure, so the page can use it too.

export const MAX_QUESTION = 4_000; // characters
export const MAX_TITLE = 80;

// Rounds of look-ups for one question, and how long after it's asked a new
// call to Claude may still start.
export const MAX_ROUNDS = 10;
export const LAST_CALL_MS = 4 * 60_000;
// Vercel stops a server run at 5 minutes. A call still going just before then
// is ended by us, so the chat is freed and says what happened.
export const STOP_MS = 285_000;

// The longest answer, its thinking included: room for a plan of 20,000
// characters.
export const MAX_ANSWER_TOKENS = 12_000;

// A chat this long takes no more questions, as all of it is sent every time.
export const MAX_CHAT_TOKENS = 60_000;

// An admin's note on a report's recommendation, in characters.
export const MAX_NOTE = 500;
