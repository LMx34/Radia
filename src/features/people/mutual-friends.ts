// The friends you and someone else have in common, as their profile says it:
// "Friends with Sam", "Friends with Sam and Theo", "Friends with Sam, Theo and
// 2 others". Null with none.
export function mutualFriendsLine(names: string[]): string | null {
  const [first, second] = names;
  if (first === undefined) return null;
  if (second === undefined) return `Friends with ${first}`;
  const others = names.length - 2;
  if (others === 0) return `Friends with ${first} and ${second}`;
  return `Friends with ${first}, ${second} and ${others === 1 ? "1 other" : `${others} others`}`;
}
