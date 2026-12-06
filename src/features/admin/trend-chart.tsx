import { linePath } from "./performance";

// A key action's daily p50 and p95 as two lines, with the target as a dotted
// line, drawn in SVG. A day without successful timings leaves a gap, and a
// day standing alone shows as a dot. The lines differ in style as well as
// colour, the legend names them, and the same numbers are in a table for
// screen readers.
//
// The drawing keeps its proportions as it scales with the page (no
// stretching), so strokes and dots stay true. (A stretched SVG with dashed,
// non-scaling strokes froze Chrome.)

const WIDTH = 600; // the whole drawing
const HEIGHT = 200;
const LEFT = 52; // room for the axis labels
const RIGHT = 8;
const TOP = 10;
const BOTTOM = 26; // room for the dates
const PLOT_WIDTH = WIDTH - LEFT - RIGHT;
const PLOT_HEIGHT = HEIGHT - TOP - BOTTOM;

type Day = { day: string; p50: number | null; p95: number | null; samples: number };

function describeDay(day: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    Date.parse(`${day}T00:00:00Z`),
  );
}

export function describeMs(value: number | null): string {
  if (value === null) return "–";
  return value >= 1000 ? `${(value / 1000).toFixed(value >= 10_000 ? 0 : 1)}s` : `${value}ms`;
}

// A round number comfortably above everything drawn.
function niceTop(value: number): number {
  const target = Math.max(value * 1.1, 1);
  const magnitude = 10 ** Math.floor(Math.log10(target));
  return ([1, 2, 2.5, 5, 10].find((multiple) => multiple * magnitude >= target) ?? 10) * magnitude;
}

// Days whose value has no neighbour to join, drawn as dots.
function lonePoints(values: (number | null)[]): number[] {
  return values.flatMap((value, index) =>
    value !== null && (values[index - 1] ?? null) === null && (values[index + 1] ?? null) === null ? [index] : [],
  );
}

const LINES = [
  { key: "p50", label: "p50 (typical)", stroke: "stroke-lilac", fill: "fill-lilac", dash: undefined },
  { key: "p95", label: "p95 (slow but common)", stroke: "stroke-rose", fill: "fill-rose", dash: "7 5" },
] as const;

export function TrendChart({ days, targetMs, title }: { days: Day[]; targetMs: number; title: string }) {
  const top = niceTop(Math.max(targetMs, ...days.map((day) => Math.max(day.p95 ?? 0, day.p50 ?? 0))));
  const yOf = (value: number) => PLOT_HEIGHT - (value / top) * PLOT_HEIGHT;
  const xOf = (index: number) => (days.length > 1 ? (index * PLOT_WIDTH) / (days.length - 1) : PLOT_WIDTH / 2);
  const slot = days.length > 1 ? PLOT_WIDTH / (days.length - 1) : PLOT_WIDTH;

  return (
    <figure>
      <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-2">
        {LINES.map((line) => (
          <li key={line.key} className="flex items-center gap-1.5">
            <svg width="24" height="6" aria-hidden="true">
              <line x1="1" x2="23" y1="3" y2="3" className={line.stroke} strokeWidth="2" strokeDasharray={line.dash} />
            </svg>
            {line.label}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <svg width="24" height="6" aria-hidden="true">
            <line x1="2" x2="22" y1="3" y2="3" className="stroke-text-muted" strokeWidth="2" strokeDasharray="1 4" strokeLinecap="round" />
          </svg>
          Target ({describeMs(targetMs)})
        </li>
      </ul>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-auto w-full"
        role="img"
        aria-label={`${title}: daily p50 and p95 against a target of ${describeMs(targetMs)}`}
      >
        {/* Axis labels and gridlines. */}
        {[1, 0.5, 0].map((share) => (
          <g key={share}>
            <text x={LEFT - 8} y={TOP + PLOT_HEIGHT * (1 - share) + 4} textAnchor="end" className="fill-text-muted text-[12px] tabular-nums">
              {share === 0 ? "0" : describeMs(top * share)}
            </text>
            <line x1={LEFT} x2={WIDTH - RIGHT} y1={TOP + PLOT_HEIGHT * (1 - share)} y2={TOP + PLOT_HEIGHT * (1 - share)} className="stroke-line" strokeWidth={1} />
          </g>
        ))}
        {days.length > 0 && (
          <>
            <text x={LEFT} y={HEIGHT - 6} className="fill-text-muted text-[12px]">{describeDay(days[0].day)}</text>
            <text x={WIDTH - RIGHT} y={HEIGHT - 6} textAnchor="end" className="fill-text-muted text-[12px]">
              {describeDay(days[days.length - 1].day)}
            </text>
          </>
        )}
        <g transform={`translate(${LEFT} ${TOP})`}>
          <line
            x1={0}
            x2={PLOT_WIDTH}
            y1={yOf(targetMs)}
            y2={yOf(targetMs)}
            className="stroke-text-muted"
            strokeWidth={2}
            strokeDasharray="1 6"
            strokeLinecap="round"
          />
          {LINES.map((line) => {
            const values = days.map((day) => day[line.key]);
            return (
              <g key={line.key}>
                <path
                  d={linePath(values, top, PLOT_WIDTH, PLOT_HEIGHT)}
                  fill="none"
                  className={line.stroke}
                  strokeWidth={2.5}
                  strokeDasharray={line.dash}
                  strokeLinejoin="round"
                />
                {lonePoints(values).map((index) => (
                  <circle key={index} cx={xOf(index)} cy={yOf(values[index] ?? 0)} r={4} className={line.fill} />
                ))}
              </g>
            );
          })}
          {/* One hit area per day, so each day's numbers show on hover. */}
          {days.map((day, index) => (
            <rect key={day.day} x={xOf(index) - slot / 2} y={0} width={slot} height={PLOT_HEIGHT} fill="transparent">
              <title>{`${describeDay(day.day)}: p50 ${describeMs(day.p50)}, p95 ${describeMs(day.p95)}, ${day.samples} timings`}</title>
            </rect>
          ))}
        </g>
      </svg>
      <table className="sr-only">
        <caption>{title}, day by day</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">p50</th>
            <th scope="col">p95</th>
            <th scope="col">Timings</th>
          </tr>
        </thead>
        <tbody>
          {days.map((day) => (
            <tr key={day.day}>
              <th scope="row">{describeDay(day.day)}</th>
              <td>{describeMs(day.p50)}</td>
              <td>{describeMs(day.p95)}</td>
              <td>{day.samples}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
