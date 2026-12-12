// Moving to any other page from within Radia closes any pop-out. Without
// this, Next.js would keep the slot showing as it was (see layout.tsx).
export default function NoPopoutElsewhere() {
  return null;
}
