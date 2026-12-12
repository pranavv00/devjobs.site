'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { MapPin, Search, SlidersHorizontal, X } from 'lucide-react';
import { filtersFromParams, filtersToParams, type JobFilters } from '@/shared/jobs';
import { trackEvent } from '@/shared/analytics';
import { Button, buttonClass } from '@/components/ui/Button';
import { FilterGroup, type FilterOption } from '@/components/ui/FilterGroup';
import { Select, TextInput } from '@/components/ui/Field';
import styles from './JobsDirectory.module.css';

export const FORM_ID = 'job-search-form';

export interface FacetSpec {
  /** Query parameter name, e.g. "experience". */
  name: string;
  legend: string;
  type?: 'radio' | 'checkbox';
  /** Field in JobFilters this facet edits. */
  field: keyof JobFilters;
  options: FilterOption[];
  note?: string;
}

function activeFilterCount(filters: JobFilters) {
  return [
    filters.experience,
    filters.employmentType,
    filters.days,
    filters.salary,
    filters.source,
  ].filter(Boolean).length;
}

/**
 * Search, facets and sort for /jobs. A plain GET form (works without JavaScript; filters are
 * associated through the `form` attribute), progressively enhanced: changes navigate
 * immediately, the URL stays the source of truth, and controls stay mounted so focus survives.
 * On small screens the facets open as a sheet.
 */
export function JobsDirectory({
  filters,
  facets,
  total,
  heading,
  children,
}: {
  filters: JobFilters;
  facets: FacetSpec[];
  total: number;
  heading: ReactNode;
  children: ReactNode;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [previousFilters, setPreviousFilters] = useState(filters);
  const [fields, setFields] = useState(filters);
  const [sheetOpen, setSheetOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // A committed navigation (including Back and Clear) replaces the whole draft.
  if (previousFilters !== filters) {
    setPreviousFilters(filters);
    setFields(filters);
  }
  const edit = (patch: Partial<JobFilters>) => setFields((current) => ({ ...current, ...patch }));

  function navigate(eventName: 'search_jobs' | 'filter_jobs') {
    const form = formRef.current;
    if (!form) return;
    const values = new URLSearchParams();
    new FormData(form).forEach((value, key) => {
      if (typeof value === 'string') values.set(key, value);
    });
    const next = filtersFromParams(values);
    const params = filtersToParams(next).toString();
    trackEvent(eventName, {
      has_query: Boolean(next.query),
      has_location: Boolean(next.location),
      salary: next.salary,
    });
    startTransition(() => router.push(`/jobs${params ? `?${params}` : ''}`, { scroll: false }));
  }

  const closeSheet = useCallback(() => {
    setSheetOpen(false);
    triggerRef.current?.focus();
  }, []);

  // Sheet behaviour: focus inside, trap Tab, Escape closes, page behind does not scroll.
  useEffect(() => {
    if (!sheetOpen) return;
    const panel = panelRef.current;
    panel?.querySelector<HTMLElement>('[data-sheet-close]')?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeSheet();
        return;
      }
      if (event.key !== 'Tab' || !panel) return;
      const focusable = [
        ...panel.querySelectorAll<HTMLElement>('button, input:not(:disabled), a[href]'),
      ].filter((element) => element.offsetParent !== null);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [sheetOpen, closeSheet]);

  const active = activeFilterCount(filters);
  const resultLabel = `${total.toLocaleString('en-US')} ${total === 1 ? 'job' : 'jobs'}`;

  return (
    <div className={styles.directory} data-directory="">
      <form
        ref={formRef}
        id={FORM_ID}
        action="/jobs"
        method="get"
        role="search"
        aria-label="Search remote jobs"
        className={styles.searchBar}
        onSubmit={(event) => {
          event.preventDefault();
          navigate('search_jobs');
        }}
        aria-busy={pending}
      >
        <div className={styles.searchField}>
          <label className="sr-only" htmlFor="job-search">
            Search job titles, companies, or skills
          </label>
          <TextInput
            id="job-search"
            type="search"
            name="q"
            icon={<Search size={18} />}
            placeholder="Job title, company or skill"
            value={fields.query}
            onChange={(event) => edit({ query: event.target.value })}
            maxLength={150}
            autoComplete="off"
            enterKeyHint="search"
          />
        </div>
        <div className={styles.locationField}>
          <label className="sr-only" htmlFor="job-location">
            Location mentioned in listing
          </label>
          <TextInput
            id="job-location"
            type="search"
            name="location"
            icon={<MapPin size={18} />}
            placeholder="Country or region"
            value={fields.location}
            onChange={(event) => edit({ location: event.target.value })}
            maxLength={100}
            autoComplete="off"
            aria-describedby="location-hint"
          />
        </div>
        <button type="submit" className={buttonClass({ variant: 'primary' }, styles.submit)}>
          Search jobs
        </button>
        <p id="location-hint" className={styles.hint}>
          Location matches the employer’s own wording. Always confirm country and work authorisation
          requirements on the listing.
        </p>
      </form>

      <div className={styles.layout}>
        <div
          ref={panelRef}
          id="job-filters"
          className={styles.panel}
          data-open={sheetOpen || undefined}
          data-filter-panel=""
          {...(sheetOpen
            ? { role: 'dialog', 'aria-modal': true, 'aria-labelledby': 'filters-title' }
            : {})}
          onChange={(event) => {
            const target = event.target as HTMLInputElement;
            if (target.form?.id === FORM_ID && target.type !== 'search') navigate('filter_jobs');
          }}
        >
          <div className={styles.panelHead}>
            <h2 id="filters-title" className={styles.panelTitle}>
              Filters
              {active > 0 && <span className={styles.panelCount}>{active} active</span>}
            </h2>
            <button
              type="button"
              className={styles.sheetClose}
              onClick={closeSheet}
              aria-label="Close filters"
              data-sheet-close=""
            >
              <X size={20} aria-hidden="true" />
            </button>
          </div>
          <div className={styles.panelBody}>
            {facets.map((facet) => {
              const raw = fields[facet.field];
              const value = typeof raw === 'boolean' ? (raw ? '1' : '') : raw;
              return (
                <FilterGroup
                  key={facet.name}
                  legend={facet.legend}
                  name={facet.name}
                  type={facet.type}
                  value={value}
                  options={facet.options}
                  form={FORM_ID}
                  note={facet.note}
                  onChange={(next) =>
                    edit({ [facet.field]: facet.field === 'salary' ? next === '1' : next })
                  }
                />
              );
            })}
            <button
              type="submit"
              form={FORM_ID}
              className={buttonClass({ variant: 'secondary', block: true }, styles.noJsApply)}
            >
              Apply filters
            </button>
          </div>
          <div className={styles.sheetFoot}>
            <Button variant="primary" block onClick={closeSheet}>
              Show {resultLabel}
            </Button>
          </div>
        </div>
        {sheetOpen && <div className={styles.scrim} onClick={closeSheet} aria-hidden="true" />}

        <section
          id="job-results"
          aria-labelledby="results-heading"
          className={styles.results}
          data-pending={pending || undefined}
        >
          <div className={styles.toolbar}>
            {heading}
            <div className={styles.toolbarControls}>
              <button
                ref={triggerRef}
                type="button"
                className={buttonClass({ variant: 'secondary', size: 'sm' }, styles.filtersButton)}
                aria-expanded={sheetOpen}
                aria-controls="job-filters"
                onClick={() => setSheetOpen(true)}
              >
                <SlidersHorizontal size={16} aria-hidden="true" />
                Filters
                {active > 0 && <span className={styles.badge}>{active}</span>}
              </button>
              <label className={styles.sort}>
                <span className={styles.sortLabel}>Sort</span>
                <Select
                  inline
                  name="sort"
                  form={FORM_ID}
                  value={fields.sort}
                  onChange={(event) => {
                    edit({ sort: event.target.value });
                    navigate('filter_jobs');
                  }}
                >
                  <option value="newest">Newest first</option>
                  <option value="company">Company A–Z</option>
                </Select>
              </label>
            </div>
          </div>
          <p className={styles.progress} role="status" aria-live="polite">
            {pending ? 'Updating results…' : ''}
          </p>
          <div className={styles.resultsBody}>{children}</div>
        </section>
      </div>
    </div>
  );
}
