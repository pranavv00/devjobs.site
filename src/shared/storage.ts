'use client';
import { useMemo, useSyncExternalStore } from 'react';
import { generateJobSlug, stableId, type JobSummary } from './jobs';
import { MAX_SKILL_LENGTH, MAX_SKILLS, uniqueSkills } from './skills';

const EVENT = 'devjobs-storage';
const STATUS_VALUES = ['saved', 'applied', 'interviewing', 'offer'] as const;
export type JobStatus = (typeof STATUS_VALUES)[number];
/** How many jobs the saved list keeps; validateSavedJobs drops anything past this. */
export const MAX_SAVED_JOBS = 1000;
type StorageKey = 'savedJobs' | 'jobStatuses' | 'userSkills' | 'homeCountry';
function subscribe(callback: () => void) {
  window.addEventListener('storage', callback);
  window.addEventListener(EVENT, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(EVENT, callback);
  };
}
function read(key: StorageKey): string {
  try {
    return window.localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}
function parse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
/**
 * Every stored status as written, including values this version doesn't show, for write paths.
 * Writes start from this instead of validateStatuses so that a tab still running this code after a
 * deploy adds a board column (or a rollback) never wipes statuses it doesn't know.
 */
function storedStatuses(): Record<string, string> {
  const value = parse(read('jobStatuses'));
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      ([id, status]) => typeof status === 'string' && status.length <= 40 && id.length <= 80,
    ),
  );
}
export function validateStatuses(value: unknown): Record<string, JobStatus> {
  // IDs such as "constructor" must default to Saved on the board and in CSV exports.
  const statuses: Record<string, JobStatus> = Object.create(null);
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [id, status] of Object.entries(value)) {
      if (STATUS_VALUES.includes(status as JobStatus)) statuses[id] = status as JobStatus;
    }
  }
  return statuses;
}
export function writeStorage(key: StorageKey, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    window.dispatchEvent(new Event(EVENT));
    return true;
  } catch {
    return false;
  }
}
/** Deletes a key (rather than storing null) and tells every open hook in this tab. */
function removeStorage(key: StorageKey) {
  try {
    localStorage.removeItem(key);
    window.dispatchEvent(new Event(EVENT));
  } catch {
    /* Nothing was stored that could be read back. */
  }
}
const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
const strings = (value: unknown, test: RegExp, max: number): string[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((v): v is string => typeof v === 'string' && test.test(v)))].slice(
        0,
        max,
      )
    : [];
/**
 * Newer summary fields, kept only when well-formed. Records saved before these fields existed
 * simply lack them; anything malformed is dropped rather than trusted.
 */
function optionalFields(raw: Record<string, unknown>): Partial<JobSummary> {
  const result: Partial<JobSummary> = {};
  if (typeof raw.companyLogo === 'string' && raw.companyLogo.length <= 2048) {
    try {
      if (new URL(raw.companyLogo).protocol === 'https:') result.companyLogo = raw.companyLogo;
    } catch {
      // Not a URL: no logo; the monogram stands in.
    }
  }
  const skills = strings(raw.skills, SLUG, 25);
  if (skills.length) result.skills = skills;
  if (typeof raw.role === 'string' && SLUG.test(raw.role)) result.role = raw.role;
  const countries = strings(raw.countries, /^[A-Z]{2}$/, 250);
  if (countries.length) result.countries = countries;
  if (raw.worldwide === true) result.worldwide = true;
  if (typeof raw.lang === 'string' && /^[a-z]{2}$/.test(raw.lang)) result.lang = raw.lang;
  if (typeof raw.locationLabel === 'string' && raw.locationLabel.trim())
    result.locationLabel = raw.locationLabel.slice(0, 80);
  return result;
}
export function validateSavedJobs(value: unknown): JobSummary[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.slice(0, MAX_SAVED_JOBS).flatMap((raw) => {
    if (
      !raw ||
      typeof raw !== 'object' ||
      typeof raw.title !== 'string' ||
      typeof raw.company !== 'string' ||
      typeof raw.url !== 'string'
    )
      return [];
    try {
      if (!['http:', 'https:'].includes(new URL(raw.url).protocol)) return [];
    } catch {
      return [];
    }
    const id =
      typeof raw.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(raw.id)
        ? raw.id
        : stableId(raw.url);
    if (seen.has(id)) return [];
    seen.add(id);
    const job: JobSummary = {
      id,
      slug: generateJobSlug({ id, title: raw.title, company: raw.company }),
      title: raw.title,
      company: raw.company,
      url: raw.url,
      source: typeof raw.source === 'string' ? raw.source : 'Job board',
      posted_at: typeof raw.posted_at === 'string' ? raw.posted_at : '',
      ...(raw.dateKind === 'updated' ? { dateKind: 'updated' as const } : {}),
      salary: typeof raw.salary === 'string' ? raw.salary : '',
      location:
        typeof raw.location === 'string' ? raw.location : 'Remote · check location requirements',
      tags: Array.isArray(raw.tags)
        ? raw.tags.filter((tag: unknown): tag is string => typeof tag === 'string').slice(0, 25)
        : [],
      excerpt: typeof raw.excerpt === 'string' ? raw.excerpt.slice(0, 180) : '',
      experience: typeof raw.experience === 'string' ? raw.experience : '',
      employmentType: typeof raw.employmentType === 'string' ? raw.employmentType : '',
      archived: raw.archived === true,
      ...optionalFields(raw),
    };
    return [job];
  });
}
/**
 * The saved list and statuses after saving or unsaving `job`, or null when the list is full.
 * Unsaving also forgets the job's board status, so saving it again starts in "Saved".
 */
export function toggleSaved<S extends string>(
  current: JobSummary[],
  statuses: Record<string, S>,
  job: JobSummary,
): { jobs: JobSummary[]; statuses: Record<string, S> } | null {
  if (current.some((j) => j.id === job.id)) {
    const rest = Object.hasOwn(statuses, job.id) ? { ...statuses } : statuses;
    if (rest !== statuses) delete rest[job.id];
    return { jobs: current.filter((j) => j.id !== job.id), statuses: rest };
  }
  if (current.length >= MAX_SAVED_JOBS) return null;
  return { jobs: [...current, job], statuses };
}

/**
 * Publish a single change to this tab after both writes succeed. localStorage has no
 * transactions, so try to put the exact previous list back if the status write fails.
 */
export function persistSavedChange(jobs: JobSummary[], statuses?: Record<string, string>): boolean {
  if (!statuses) return writeStorage('savedJobs', jobs);
  try {
    const storage = window.localStorage;
    const previous = storage.getItem('savedJobs');
    const serialized = JSON.stringify(jobs);
    storage.setItem('savedJobs', serialized);
    try {
      storage.setItem('jobStatuses', JSON.stringify(statuses));
      return true;
    } catch {
      // Avoid reverting a newer list written by another tab.
      if (storage.getItem('savedJobs') === serialized) {
        if (previous === null) storage.removeItem('savedJobs');
        else storage.setItem('savedJobs', previous);
      }
      return false;
    } finally {
      window.dispatchEvent(new Event(EVENT));
    }
  } catch {
    return false;
  }
}

/** A job just unsaved, with what Undo needs to put it back exactly where it was. */
export interface RemovedJob {
  job: JobSummary;
  /**
   * Stored board status before removal, as written (it may be one a newer version added);
   * undefined means "Saved".
   */
  status?: string;
  /** Position in the saved list, so it returns to the same place in its column. */
  index: number;
}
/**
 * The saved list and statuses with `removed` put back, or null when the list is full. If the job
 * was saved again in the meantime, the current copy and status win.
 */
export function restoreRemoved(
  current: JobSummary[],
  statuses: Record<string, string>,
  removed: RemovedJob,
): { jobs: JobSummary[]; statuses: Record<string, string> } | null {
  if (current.some((j) => j.id === removed.job.id)) return { jobs: current, statuses };
  if (current.length >= MAX_SAVED_JOBS) return null;
  const jobs = [...current];
  jobs.splice(Math.min(removed.index, jobs.length), 0, removed.job);
  return {
    jobs,
    statuses: removed.status ? { ...statuses, [removed.job.id]: removed.status } : statuses,
  };
}

// The last unsave in this tab, for Undo. In memory only: it is gone on reload, like any undo.
// The toast calls dismissRemoved when it closes, so saving the job again later is a fresh save.
let lastRemoved: RemovedJob | null = null;
const removedListeners = new Set<() => void>();
function setLastRemoved(value: RemovedJob | null) {
  lastRemoved = value;
  removedListeners.forEach((listener) => listener());
}
/** Calls `listener` whenever the last removed job changes, synchronously with the removal. */
export function subscribeRemoved(listener: () => void) {
  removedListeners.add(listener);
  return () => {
    removedListeners.delete(listener);
  };
}
/** The last job unsaved in this tab, or null (always null on the server). */
export function useLastRemoved(): RemovedJob | null {
  return useSyncExternalStore(
    subscribeRemoved,
    () => lastRemoved,
    () => null,
  );
}
/** Forgets the last removed job, so Undo (and re-save as undo) no longer applies. */
export function dismissRemoved() {
  if (lastRemoved) setLastRemoved(null);
}
/** Puts the last unsaved job back with its status: 'ok', or why it could not. */
export function undoRemove(): 'ok' | 'full' | 'storage' {
  if (!lastRemoved) return 'storage';
  const statuses = storedStatuses();
  const next = restoreRemoved(savedSnapshot(), statuses, lastRemoved);
  if (!next) return 'full';
  if (!persistSavedChange(next.jobs, next.statuses !== statuses ? next.statuses : undefined))
    return 'storage';
  setLastRemoved(null);
  return 'ok';
}
export function validateSkills(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return uniqueSkills(
    value
      .filter((s): s is string => typeof s === 'string')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.length > 0 && s.length <= MAX_SKILL_LENGTH),
  ).slice(0, MAX_SKILLS);
}

// All save buttons observe the same serialized list. Decode once per storage change.
let lastSaved: { raw: string; jobs: JobSummary[] } | undefined;
function savedSnapshot() {
  const raw = read('savedJobs');
  if (lastSaved?.raw !== raw) lastSaved = { raw, jobs: validateSavedJobs(parse(raw)) };
  return lastSaved.jobs;
}
const emptySaved: JobSummary[] = [];
const serverSaved = () => emptySaved;

function useStorageValue(key: StorageKey) {
  return useSyncExternalStore(
    subscribe,
    () => read(key),
    () => '',
  );
}
export function useSavedJobs() {
  const savedJobs = useSyncExternalStore(subscribe, savedSnapshot, serverSaved);
  const rawStatuses = useStorageValue('jobStatuses');
  const jobStatuses = useMemo(() => validateStatuses(parse(rawStatuses)), [rawStatuses]);
  function toggleSave(job: JobSummary) {
    const current = savedSnapshot();
    // Raw statuses, so values this version doesn't know survive the write (see storedStatuses).
    const statuses = storedStatuses();
    const index = current.findIndex((j) => j.id === job.id);
    // While the Undo toast is up, saving the job just removed again works as Undo (status and
    // place come back), so the save button itself is an undo for users who never reach the toast.
    const next =
      index < 0 && lastRemoved && lastRemoved.job.id === job.id
        ? restoreRemoved(current, statuses, lastRemoved)
        : toggleSaved(current, statuses, job);
    if (
      !next ||
      !persistSavedChange(next.jobs, next.statuses !== statuses ? next.statuses : undefined)
    )
      return false;
    if (index >= 0) {
      // Keep the stored copy (it may hold fields this page's copy lacks) for Undo.
      // hasOwn: an id like "constructor" must not pick up an inherited value.
      const status = Object.hasOwn(statuses, job.id) ? statuses[job.id] : undefined;
      setLastRemoved({ job: current[index], status, index });
    } else if (lastRemoved?.job.id === job.id) {
      setLastRemoved(null);
    }
    return true;
  }
  function updateJobStatus(id: string, status: JobStatus) {
    if (!STATUS_VALUES.includes(status)) return false;
    return writeStorage('jobStatuses', { ...storedStatuses(), [id]: status });
  }
  return { savedJobs, jobStatuses, toggleSave, updateJobStatus };
}
export function useSkills() {
  const raw = useStorageValue('userSkills');
  const skills = useMemo(() => validateSkills(parse(raw)), [raw]);
  return {
    skills,
    saveSkills: (next: string[]) => writeStorage('userSkills', validateSkills(next)),
  };
}

const ISO2 = /^[A-Z]{2}$/;

/**
 * The country last picked in the /jobs search bar (ISO-2), so a returning visitor is offered it
 * instead of starting from every country again. Only ever suggested, never applied by itself:
 * a link someone shares (or an old bookmark) must show exactly the results in its URL.
 * Only the select records it, so opening a shared link with a country doesn't change what is
 * remembered; each pick replaces the last one. Picking "Any country" removes the key entirely,
 * matching the privacy page's promise that it is forgotten.
 */
export function useHomeCountry() {
  const stored = parse(useStorageValue('homeCountry'));
  const country = typeof stored === 'string' && ISO2.test(stored) ? stored : '';
  return {
    country,
    rememberCountry: (code: string | undefined) => {
      if (code && ISO2.test(code)) writeStorage('homeCountry', code);
      else removeStorage('homeCountry');
    },
  };
}
