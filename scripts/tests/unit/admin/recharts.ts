// Stands in for "recharts" in the admin centre's tests, as it draws nothing
// outside a browser. Each part of a chart becomes an element (<rc-axis>,
// <rc-series>…) whose data-is attribute says, as JSON, what it was given.
//
//   vi.mock("recharts", async (importOriginal) => ({ ...(await importOriginal<object>()), ...(await import("./recharts")) }));
//
// Anything a chart gives as a function is called, as Recharts would call it:
// tick formatters for each tick, tooltips for each point, and dots and
// labels for each point (at x = 100, 200…, y = 50, in a bar 20 by 10).
// Settings left out are filled in with Recharts' own defaults, so leaving one
// out and writing out its default are the same.
import { Children, cloneElement, createContext, createElement, isValidElement, useContext, type ComponentType, type ReactNode } from "react";

type Row = Record<string, unknown>;
type Key = string | number | ((row: Row) => unknown);
type Props = Record<string, unknown> & { children?: ReactNode };

const Data = createContext<Row[]>([]);
const read = (row: Row, key: unknown) => {
  const value = typeof key === "function" ? (key as (row: Row) => unknown)(row) : row[key as string];
  return value === undefined ? null : value;
};

// The settings in some props: not the functions, and not what's undefined.
function settings(props: Props, defaults: Row, leaveOut: string[] = []): Row {
  const given = Object.entries(props).filter(
    ([name, value]) => value !== undefined && typeof value !== "function" && !["children", ...leaveOut].includes(name),
  );
  return { ...defaults, ...Object.fromEntries(given) };
}

const part = (name: string, is: unknown, ...children: ReactNode[]) => createElement(`rc-${name}`, { "data-is": JSON.stringify(is) }, ...children);

// Something given as an element, a component or a drawing function, drawn.
function draw(given: unknown, props: object): ReactNode {
  if (isValidElement(given)) return cloneElement(given, props);
  return createElement(given as ComponentType<object>, props);
}

export const ResponsiveContainer = ({ children, ...props }: Props) => part("size", settings(props, {}), children);

const chart = (kind: string) =>
  function Chart({ data = [], children, ...props }: Props & { data?: Row[] }) {
    return createElement(Data.Provider, { value: data }, part("chart", { kind, ...settings(props, { layout: "horizontal", accessibilityLayer: true }) }, children));
  };
export const AreaChart = chart("AreaChart");
export const BarChart = chart("BarChart");
export const LineChart = chart("LineChart");
export const ComposedChart = chart("ComposedChart");
// A pie holds its own figures, so they're handed to the chart's tooltip too.
const AnyChart = chart("PieChart");
export const PieChart = (props: Props) => createElement(AnyChart, { ...props, data: slicesIn(props.children) });

function slicesIn(node: ReactNode): Row[] {
  for (const child of Children.toArray(node)) {
    if (!isValidElement<Props & { data?: Row[] }>(child)) continue;
    const found = child.type === Pie ? (child.props.data ?? []) : slicesIn(child.props.children);
    if (found.length) return found;
  }
  return [];
}

export const CartesianGrid = (props: Props) => part("grid", settings(props, { horizontal: true, vertical: true }));

// An axis, with what's along it: each category, or each tick (when a chart
// leaves the ticks to Recharts, a few numbers show how they're written).
const axis = (direction: "x" | "y", defaults: Row) =>
  function Axis(props: Props) {
    const rows = useContext(Data);
    const is = settings(props, defaults, ["dataKey"]);
    const along = is.type === "category" ? rows.map((row) => read(row, props.dataKey)) : ((is.ticks as unknown[]) ?? [0, 1, 25, 1500, 12_900]);
    const write = props.tickFormatter as ((value: unknown, index: number) => unknown) | undefined;
    return part("axis", { direction, ...is, along, written: along.map((value, index) => String(write ? write(value, index) : value)) });
  };
const AXIS = { allowDecimals: true, axisLine: true, hide: false, interval: "preserveEnd", minTickGap: 5, tick: true, tickCount: 5, tickLine: true };
export const XAxis = axis("x", { ...AXIS, orientation: "bottom", type: "category", xAxisId: 0 });
export const YAxis = axis("y", { ...AXIS, orientation: "left", type: "number", yAxisId: 0, width: 60 });

export const ReferenceLine = (props: Props) => part("reference", settings(props, { xAxisId: 0, yAxisId: 0 }));

// Its settings, then its box for each point in turn.
export function Tooltip({ content, ...props }: Props) {
  const rows = useContext(Data);
  const hidden = draw(content, { active: false, payload: [] });
  return part(
    "tooltip",
    settings(props, {}),
    createElement("rc-hidden", null, hidden),
    ...rows.map((row, index) =>
      createElement("rc-tip", { key: index }, draw(content, { active: true, label: row.name ?? row.label, payload: [{ payload: row }, { payload: row }] })),
    ),
  );
}

// A series, with its value at each point, and the dots it draws itself.
const Values = createContext<{ rows: Row[]; seriesKey: unknown }>({ rows: [], seriesKey: undefined });
const at = (index: number) => (index + 1) * 100;

const series = (kind: string, defaults: Row) =>
  function Series({ data, children, ...props }: Props & { data?: Row[]; dataKey: Key }) {
    const inherited = useContext(Data);
    const rows = data ?? inherited;
    const values = rows.map((row) => read(row, props.dataKey));
    const dots =
      typeof props.dot === "function" || isValidElement(props.dot)
        ? values.map((value, index) =>
            createElement(
              "rc-dot",
              { key: index },
              draw(props.dot, value === null ? { index, value, payload: rows[index] } : { cx: at(index), cy: 50, index, value, payload: rows[index] }),
            ),
          )
        : [];
    const is = { kind, ...settings(props, defaults, ["dataKey", "nameKey", "dot"]), values };
    const plainDot = typeof props.dot === "function" || isValidElement(props.dot) ? {} : { dot: props.dot ?? true };
    const names = props.nameKey === undefined ? {} : { names: rows.map((row) => read(row, props.nameKey)) };
    return createElement(
      Values.Provider,
      { value: { rows, seriesKey: props.dataKey } },
      part("series", { ...is, ...(kind === "line" ? plainDot : {}), ...names }, ...dots, children),
    );
  };
export const Area = series("area", { connectNulls: false, type: "linear", xAxisId: 0, yAxisId: 0 });
export const Line = series("line", { connectNulls: false, type: "linear", xAxisId: 0, yAxisId: 0 });
export const Bar = series("bar", { xAxisId: 0, yAxisId: 0 });
export const Cell = (props: Props) => part("cell", settings(props, {}));

export function LabelList({ content, dataKey }: Props) {
  const { rows, seriesKey } = useContext(Values);
  return rows.map((row, index) =>
    createElement(
      "rc-label",
      { key: index },
      draw(content, { index, x: at(index), y: 50, width: 20, height: 10, value: read(row, dataKey ?? seriesKey) }),
    ),
  );
}

export const Pie = series("pie", {});
