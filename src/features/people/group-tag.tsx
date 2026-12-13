import { colourOf, type GroupSummary } from "@/features/people/groups";
import { FlameIcon, MIN_STREAK_SHOWN } from "@/features/streaks/flame";

// A small coloured tag with a group's name, e.g. on posts from people you
// share that group with, and the group's streak after it from 2 weeks up.
export function GroupTag({ group }: { group: GroupSummary }) {
  const colour = colourOf(group.colour);
  return (
    <span
      data-group-tag={group.name}
      className="inline-flex max-w-full items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium"
      style={{ color: colour, backgroundColor: `${colour}1f`, boxShadow: `inset 0 0 0 1px ${colour}40` }}
    >
      <GroupDot colour={group.colour} className="size-1.5" />
      <span className="truncate">{group.name}</span>
      {group.streak !== undefined && group.streak >= MIN_STREAK_SHOWN && (
        <span data-group-streak={group.streak} className="inline-flex shrink-0 items-center gap-0.5 tabular-nums">
          <FlameIcon />
          <span aria-hidden="true">{group.streak}</span>
          <span className="sr-only">{`${group.streak}-week group streak`}</span>
        </span>
      )}
    </span>
  );
}

export function GroupTags({ groups }: { groups: GroupSummary[] }) {
  if (groups.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1.5">
      {groups.map((group) => (
        <GroupTag key={group.id} group={group} />
      ))}
    </span>
  );
}

// Just the group's colour, as a dot.
export function GroupDot({ colour, className = "size-3" }: { colour: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 rounded-full ${className}`}
      style={{ backgroundColor: colourOf(colour) }}
    />
  );
}
