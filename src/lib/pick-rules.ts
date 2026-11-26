// Limits for picks, shared by the browser and the server.

// Longest caption allowed. The database refuses anything longer too, so
// changing this also needs a database change.
export const MAX_CAPTION_LENGTH = 150;

// Searching starts once this many letters have been typed.
export const MIN_SEARCH_LENGTH = 2;
