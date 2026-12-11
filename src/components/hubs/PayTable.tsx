import Link from 'next/link';
import type { SalaryStats } from '@/shared/stats';
import { count, percent, usd, usdK } from '@/shared/hub-format';
import { DataTable } from '@/components/ui/DataTable';
import styles from './hubs.module.css';

export interface PayRow {
  key: string;
  label: string;
  href?: string;
  /** Listings in the group. */
  count: number;
  pay: SalaryStats;
  /** Share of all listings in this group, shown as its own column when given. */
  share?: number;
}

/** Median pay by group with sample sizes; "—" where the sample is below the minimum. */
export function PayTable({
  caption,
  header,
  rows,
  footnote,
}: {
  caption: string;
  header: string;
  rows: PayRow[];
  footnote?: string;
}) {
  const shares = rows.some((row) => row.share !== undefined);
  return (
    <DataTable
      caption={caption}
      columns={[
        {
          key: 'label',
          header,
          cell: (row: PayRow) =>
            row.href ? (
              <Link href={row.href} prefetch={false} className={styles.cellLink}>
                {row.label}
              </Link>
            ) : (
              row.label
            ),
        },
        ...(shares
          ? [
              {
                key: 'demand',
                header: 'Share of listings',
                numeric: true,
                cell: (row: PayRow) => (row.share === undefined ? '—' : percent(row.share)),
              },
            ]
          : []),
        {
          key: 'median',
          header: 'Median',
          numeric: true,
          cell: (row: PayRow) => (row.pay.annualUsd ? usd(row.pay.annualUsd.median) : '—'),
        },
        {
          key: 'mid',
          header: 'Middle half',
          numeric: true,
          cell: (row: PayRow) =>
            row.pay.annualUsd
              ? `${usdK(row.pay.annualUsd.p25)}–${usdK(row.pay.annualUsd.p75)}`
              : '—',
        },
        {
          key: 'n',
          header: 'Postings with pay',
          numeric: true,
          cell: (row: PayRow) => (row.pay.annualUsd ? count(row.pay.annualUsd.n) : '—'),
        },
        {
          key: 'share',
          header: 'Listings stating pay',
          numeric: true,
          cell: (row: PayRow) => `${percent(row.pay.disclosed.share)} of ${count(row.count)}`,
        },
      ]}
      rows={rows}
      rowKey={(row) => row.key}
      footnote={footnote}
    />
  );
}
