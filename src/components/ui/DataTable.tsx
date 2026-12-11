import type { ReactNode } from 'react';
import styles from './DataTable.module.css';

export interface Column<Row> {
  key: string;
  header: string;
  /** Right-aligned mono figures. */
  numeric?: boolean;
  /** Below 640px, give this cell the full row instead of half (long text, lists). */
  wide?: boolean;
  cell: (row: Row) => ReactNode;
}

/**
 * A plain data table with a caption. The first column is the row header. Below 640px each row
 * becomes a block: the row header on its own line, then the other cells as labelled pairs two
 * to a line (or one, for `wide` columns), so nothing scrolls sideways and long tables stay short.
 */
export function DataTable<Row>({
  caption,
  captionHidden = false,
  columns,
  rows,
  rowKey,
  footnote,
}: {
  caption: string;
  captionHidden?: boolean;
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  footnote?: ReactNode;
}) {
  return (
    <figure className={styles.figure} data-data-table="">
      <table className={styles.table} role="table">
        <caption className={captionHidden ? 'sr-only' : styles.caption}>{caption}</caption>
        <thead role="rowgroup">
          <tr role="row">
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                role="columnheader"
                className={column.numeric ? styles.numeric : undefined}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((row) => (
            <tr key={rowKey(row)} role="row">
              {columns.map((column, index) =>
                index === 0 ? (
                  <th key={column.key} scope="row" role="rowheader">
                    {column.cell(row)}
                  </th>
                ) : (
                  <td
                    key={column.key}
                    role="cell"
                    data-label={column.header}
                    className={
                      [column.numeric && styles.numeric, column.wide && styles.wide]
                        .filter(Boolean)
                        .join(' ') || undefined
                    }
                  >
                    {column.cell(row)}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {footnote && <figcaption className={styles.footnote}>{footnote}</figcaption>}
    </figure>
  );
}
