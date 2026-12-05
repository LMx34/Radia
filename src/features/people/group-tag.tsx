import { colourOf, type GroupSummary } from "@/features/people/groups";

// A small coloured tag with a group's name, e.g. on posts from people you
// share that group with.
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
