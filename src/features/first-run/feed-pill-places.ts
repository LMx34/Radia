// Where the Feed's notifications pill goes: the post numbers (1-based) after
// which a pill is shown, in order. After every 5th post, or, on a Feed with
// 1 to 4 posts, once after the last one. No imports: kept plain so it's easy
// to test.

const EVERY = 5;

export function notificationsPillPlaces(postCount: number): number[] {
  if (!Number.isInteger(postCount) || postCount <= 0) return [];
  if (postCount < EVERY) return [postCount];
  const places: number[] = [];
  for (let place = EVERY; place <= postCount; place += EVERY) places.push(place);
  return places;
}
