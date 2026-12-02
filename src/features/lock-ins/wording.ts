// Which message Home shows under the stereo about friends locking in (see
// friends-line.tsx), and where tapping it goes. Null: show nothing.
//   first-on-air  nobody's locked in yet but you have
//   be-first      nobody has, you included
//   all           every one of your friends has (with 2 or more)
//   some          `count` of them have
export type LockInLine =
  | { kind: "first-on-air" | "be-first" | "all" | "some"; count: number; href: "/pick" | "/people" }
  | null;

export function lockInLine(count: number, total: number, youHavePicked: boolean): LockInLine {
  if (total === 0) return null;
  if (count === 0) {
    return youHavePicked
      ? { kind: "first-on-air", count, href: "/people" }
      : { kind: "be-first", count, href: "/pick" };
  }
  if (count === total && count > 1) return { kind: "all", count, href: "/people" };
  return { kind: "some", count, href: "/people" };
}
