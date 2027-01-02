// A friend who could be added to a group. canAdd is false if they've turned
// off "Friends can add me to groups".
export type FriendToAdd = { id: string; name: string; photo: string | null; canAdd: boolean };

// The most the database adds at once.
export const MAX_FRIENDS_AT_ONCE = 200;

// The list has a search box once there are more friends than this.
export const SEARCH_ABOVE = 10;

export const byName = (one: FriendToAdd, other: FriendToAdd) => one.name.localeCompare(other.name, "en-GB");

// Ignores capitals and accents, so "zoe" finds "Zoë".
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("en-GB");

export function matching(friends: FriendToAdd[], search: string): FriendToAdd[] {
  const wanted = plain(search).trim();
  return wanted ? friends.filter((friend) => plain(friend.name).includes(wanted)) : friends;
}
