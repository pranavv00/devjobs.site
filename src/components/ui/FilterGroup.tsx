import type { ReactNode } from 'react';
import styles from './FilterGroup.module.css';

export interface FilterOption {
  value: string;
  label: string;
  /** Number of results if this option were chosen. Omit when unknown. */
  count?: number;
}

/**
 * One facet as a fieldset of radios (single choice) or checkboxes, each with a live count.
 * Options with no results are disabled unless already selected. Inputs carry `form` so the
 * group can sit outside the <form> element it submits with.
 */
export function FilterGroup({
  legend,
  name,
  type = 'radio',
  value,
  options,
  onChange,
  form,
  note,
  collapseAfter,
  moreLabel,
}: {
  legend: string;
  name: string;
  type?: 'radio' | 'checkbox';
  /** Selected value(s). For a single checkbox pass the checked option's value or ''. */
  value: string;
  options: FilterOption[];
  onChange?: (value: string) => void;
  form?: string;
  note?: ReactNode;
  /** Show this many options; the rest sit in a native disclosure (open when one is selected). */
  collapseAfter?: number;
  /** Summary of the disclosure, e.g. "All 64 skills". */
  moreLabel?: string;
}) {
  const active = value !== '' && options.some((option) => option.value === value && option.value);
  const limit =
    collapseAfter && options.length > collapseAfter + 2 ? collapseAfter : options.length;
  const head = options.slice(0, limit);
  const rest = options.slice(limit);
  const renderOption = (option: FilterOption) => {
    const checked = option.value === value;
    const disabled = option.count === 0 && !checked;
    return (
      <label className={styles.option} key={option.value || 'any'}>
        <input
          type={type}
          name={name}
          value={option.value}
          checked={checked}
          disabled={disabled}
          form={form}
          onChange={(event) =>
            onChange?.(
              type === 'checkbox' ? (event.target.checked ? option.value : '') : option.value,
            )
          }
        />
        <span className={styles.label} title={option.label.length > 24 ? option.label : undefined}>
          {option.label}
        </span>
        {option.count !== undefined && (
          <span className={styles.count}>
            {option.count.toLocaleString('en-US')}
            <span className="sr-only"> jobs</span>
          </span>
        )}
      </label>
    );
  };
  return (
    <fieldset className={styles.group} data-filter-group={name}>
      <legend className={styles.legend}>
        <span>{legend}</span>
        {active && <span className={styles.activeMark}>Active</span>}
      </legend>
      <div className={styles.options}>{head.map(renderOption)}</div>
      {rest.length > 0 && (
        <details className={styles.more} open={rest.some((option) => option.value === value)}>
          <summary className={styles.moreSummary}>{moreLabel ?? `${rest.length} more`}</summary>
          <div className={`${styles.options} ${styles.moreOptions}`}>{rest.map(renderOption)}</div>
        </details>
      )}
      {note && <p className={styles.note}>{note}</p>}
    </fieldset>
  );
}
