import type { DailyActivity, DailyPlaybacks } from "./data";

// A daily figure as thin lilac bars, one per Brisbane day, drawn in SVG: daily
// active users, and preview plays. Each bar has its own tooltip (its title),
// and the same numbers are in a table for screen readers.

const HEIGHT = 160;

function describeDay(day: string, withWeekday = true): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: withWeekday ? "short" : undefined,
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(Date.parse(`${day}T00:00:00Z`));
}

// A round number at or above the highest value, for the top gridline.
function niceCeiling(value: number): number {
  if (value <= 4) return 4;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((multiple) => multiple * magnitude >= value / 4)! * magnitude;
  return Math.ceil(value / step) * step;
}

export function ActivityChart({ days }: { days: DailyActivity[] }) {
  return (
    <DailyBars
      title="Daily active users"
      emptyText="No visits recorded yet"
      columns={["Active users", "Visits"]}
      days={days.map((day) => ({
        day: day.day,
        value: day.activeUsers,
        tooltip: `${day.activeUsers} active, ${day.visits} visits`,
        cells: [day.activeUsers, day.visits],
      }))}
    />
  );
}

export function PlaybackChart({ days }: { days: DailyPlaybacks[] }) {
  return (
    <DailyBars
      title="Playbacks per day"
      emptyText="No playbacks recorded yet"
      columns={["Playbacks"]}
      days={days.map((day) => ({
        day: day.day,
        value: day.plays,
        tooltip: `${day.plays} ${day.plays === 1 ? "playback" : "playbacks"}`,
        cells: [day.plays],
      }))}
    />
  );
}

type Bar = { day: string; value: number; tooltip: string; cells: number[] };

function DailyBars({ title, emptyText, columns, days }: { title: string; emptyText: string; columns: string[]; days: Bar[] }) {
  const most = Math.max(0, ...days.map((day) => day.value));
  const top = niceCeiling(most);
  const width = Math.max(days.length, 1) * 10;
  const barWidth = 8; // 10 per day, leaving a 2px gap
  const empty = most === 0;

  return (
    <figure>
      <div className="flex gap-2">
        <div className="flex h-40 flex-col justify-between text-right text-xs text-text-muted tabular-nums" aria-hidden="true">
          <span>{top}</span>
          <span>{top / 2}</span>
          <span>0</span>
        </div>
        <div className="relative h-40 flex-1">
          <svg
            viewBox={`0 0 ${width} ${HEIGHT}`}
            preserveAspectRatio="none"
            className="absolute inset-0 size-full overflow-visible"
            role="img"
            aria-label={`${title}, ${describeDay(days[0]?.day ?? "", false)} to ${describeDay(days.at(-1)?.day ?? "", false)}`}
          >
            {[0, 0.5, 1].map((share) => (
              <line
                key={share}
                x1={0}
                x2={width}
                y1={HEIGHT * share}
                y2={HEIGHT * share}
                className="stroke-line"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {days.map((day, index) => {
              const barHeight = top ? (day.value / top) * HEIGHT : 0;
              const x = index * 10 + 1;
              return (
                <g key={day.day}>
                  {/* A full-height hit area, so the tooltip is easy to reach. */}
                  <rect x={index * 10} y={0} width={10} height={HEIGHT} fill="transparent">
                    <title>{`${describeDay(day.day)}: ${day.tooltip}`}</title>
                  </rect>
                  {barHeight > 0 && (
                    <path
                      d={roundedTopBar(x, HEIGHT - barHeight, barWidth, barHeight)}
                      className="pointer-events-none fill-lilac"
                    />
                  )}
                </g>
              );
            })}
          </svg>
          {empty && (
            <p className="absolute inset-0 grid place-items-center text-sm text-text-muted">{emptyText}</p>
          )}
        </div>
      </div>
      <figcaption className="mt-1 flex justify-between pl-6 text-xs text-text-muted" aria-hidden="true">
        <span>{describeDay(days[0]?.day ?? "", false)}</span>
        <span>{describeDay(days.at(-1)?.day ?? "", false)}</span>
      </figcaption>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            {columns.map((column) => (
              <th key={column} scope="col">{column}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {days.map((day) => (
            <tr key={day.day}>
              <th scope="row">{describeDay(day.day)}</th>
              {day.cells.map((cell, index) => (
                <td key={columns[index]}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

// A bar with its top corners rounded (up to 4 units), sitting on the baseline.
function roundedTopBar(x: number, y: number, width: number, height: number): string {
  const r = Math.min(4, width / 2, height);
  return `M${x},${y + height} V${y + r} Q${x},${y} ${x + r},${y} H${x + width - r} Q${x + width},${y} ${x + width},${y + r} V${y + height} Z`;
}
