import type { ReactNode } from "react";
import { TABLE, TD, TH } from "./ui";

// One column of a table: its heading, and what it shows for a row. Keeping
// the two together means a value can never sit under the wrong heading.
export type Column<Row> = {
  heading: string;
  value: (row: Row) => ReactNode;
  className?: string; // extra styles for its values
  namesRow?: boolean; // this column says what the row is, for screen readers
};

// A plain table: one column per entry in `columns`, one row per entry in
// `rows`. For server components only, as a column's functions can't be passed
// to the browser. (The Users table, which sorts in the browser, draws its own.)
export function DataTable<Row>({
  columns,
  rows,
  rowKey,
  className = "",
  rowClassName,
}: {
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  className?: string;
  rowClassName?: string;
}) {
  return (
    <table className={`${TABLE} ${className}`}>
      <thead>
        <tr>
          {columns.map(({ heading }) => (
            <th key={heading} scope="col" className={TH}>{heading}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={rowKey(row)} className={rowClassName}>
            {columns.map(({ heading, value, className: styles = "", namesRow }) =>
              namesRow ? (
                <th key={heading} scope="row" className={`${TD} ${styles}`}>{value(row)}</th>
              ) : (
                <td key={heading} className={`${TD} ${styles}`}>{value(row)}</td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
