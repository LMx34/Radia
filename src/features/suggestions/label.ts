// The line under a suggested person's name: "1 mutual friend",
// "3 mutual friends", or nothing when there are none.
export function mutualFriendsLabel(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  return count === 1 ? "1 mutual friend" : `${count} mutual friends`;
}
