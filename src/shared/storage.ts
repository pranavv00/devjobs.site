'use client';
import { useMemo, useSyncExternalStore } from 'react';
import { generateJobSlug, stableId, type JobSummary } from './jobs';
import { MAX_SKILL_LENGTH, MAX_SKILLS, uniqueSkills } from './skills';

const EVENT = 'devjobs-storage';
const STATUS_VALUES = ['saved', 'applied', 'interviewing', 'offer'] as const;
export type JobStatus = (typeof STATUS_VALUES)[number];
/** How many jobs the saved list keeps; validateSavedJobs drops anything past this. */
export const MAX_SAVED_JOBS = 1000;
type StorageKey = 'savedJobs' | 'jobStatuses' | 'userSkills';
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
function validateStatuses(value: unknown): Record<string, JobStatus> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (Object.fromEntries(
        Object.entries(value).filter(([, status]) => STATUS_VALUES.includes(status as JobStatus)),
      ) as Record<string, JobStatus>)
    : {};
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
export function toggleSaved(
  current: JobSummary[],
  statuses: Record<string, JobStatus>,
  job: JobSummary,
): { jobs: JobSummary[]; statuses: Record<string, JobStatus> } | null {
  if (current.some((j) => j.id === job.id)) {
    const rest = { ...statuses };
    delete rest[job.id];
    return { jobs: current.filter((j) => j.id !== job.id), statuses: rest };
  }
  if (current.length >= MAX_SAVED_JOBS) return null;
  return { jobs: [...current, job], statuses };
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
    const statuses = validateStatuses(parse(read('jobStatuses')));
    const next = toggleSaved(savedSnapshot(), statuses, job);
    if (!next || !writeStorage('savedJobs', next.jobs)) return false;
    // Best effort: the job is already saved or removed even if this write fails.
    if (next.statuses !== statuses) writeStorage('jobStatuses', next.statuses);
    return true;
  }
  function updateJobStatus(id: string, status: JobStatus) {
    if (!STATUS_VALUES.includes(status)) return false;
    return writeStorage('jobStatuses', {
      ...validateStatuses(parse(read('jobStatuses'))),
      [id]: status,
    });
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
