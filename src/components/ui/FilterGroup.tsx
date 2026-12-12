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
}) {
  const active = value !== '' && options.some((option) => option.value === value && option.value);
  return (
    <fieldset className={styles.group} data-filter-group={name}>
      <legend className={styles.legend}>
        <span>{legend}</span>
        {active && <span className={styles.activeMark}>Active</span>}
      </legend>
      <div className={styles.options}>
        {options.map((option) => {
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
              <span className={styles.label}>{option.label}</span>
              {option.count !== undefined && (
                <span className={styles.count}>
                  {option.count.toLocaleString('en-US')}
                  <span className="sr-only"> jobs</span>
                </span>
              )}
            </label>
          );
        })}
      </div>
      {note && <p className={styles.note}>{note}</p>}
    </fieldset>
  );
}
