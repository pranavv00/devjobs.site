'use client';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  dismissRemoved,
  subscribeRemoved,
  undoRemove,
  useLastRemoved,
  type RemovedJob,
} from '@/shared/storage';
import styles from './UndoToast.module.css';

const VISIBLE_MS = 10_000;
const FAILED: Record<'full' | 'storage', string> = {
  full: 'Could not restore: your saved list is full. Remove a job first.',
  storage: 'Could not restore. Browser storage may be full or disabled.',
};

/**
 * Puts focus back where it was before the removal, or on the job's title link if its row was
 * rebuilt (Saved board), or on <main>, so it never drops to <body> when the toast's buttons go.
 */
function restoreFocus(previous: Element | null, jobId: string) {
  const target =
    previous instanceof HTMLElement && previous.isConnected && previous !== document.body
      ? previous
      : (document.querySelector<HTMLElement>(
          `[data-job-id="${CSS.escape(jobId)}"] a[data-track-view]`,
        ) ?? document.getElementById('main-content'));
  target?.focus();
}

/**
 * "Removed “Title”. Undo" after any job is unsaved, so one mistaken tap doesn't lose a job and its
 * board status (Interviewing, say). Mounted once in the root layout, so it survives the Saved
 * board removing the row, and its live region (the <p>) is always in the page, which screen
 * readers need to announce a change.
 *
 * Fixed at the bottom so showing or hiding it never moves the page. Hides after 10 s, but waits
 * while a keyboard user is on its buttons or a mouse is over it; × hides it at once. Hiding
 * forgets the removal (dismissRemoved), so saving the job again later is an ordinary save.
 *
 * Focus: it never takes focus from where the user is. Only when the focused save button went away
 * with its row (the Saved board) does focus move to Undo, so the next Tab doesn't restart at the
 * top of the page.
 */
export function UndoToast() {
  const shown = useLastRemoved();
  const [failed, setFailed] = useState<{ for: RemovedJob; reason: 'full' | 'storage' } | null>(
    null,
  );
  // "Restored …" for screen readers after Undo, since the toast itself goes away.
  const [restored, setRestored] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const undoRef = useRef<HTMLButtonElement>(null);
  const messageId = useId();
  // Where focus was at the moment of removal (usually its save button). Recorded synchronously in
  // the click handler, before React re-renders and possibly removes that button.
  const returnFocus = useRef<Element | null>(null);

  const hide = useCallback(() => {
    if (shown && ref.current?.contains(document.activeElement))
      restoreFocus(returnFocus.current, shown.job.id);
    dismissRemoved();
  }, [shown]);

  useEffect(
    () =>
      subscribeRemoved(() => {
        if (document.activeElement && !ref.current?.contains(document.activeElement))
          returnFocus.current = document.activeElement;
      }),
    [],
  );

  useEffect(() => {
    if (!shown) return;
    const previous = returnFocus.current;
    // Safari and Firefox don't focus a button on click, so a mouse removal leaves focus on body:
    // nothing to fix then. Move focus only if a real element had it and was removed.
    if (previous && previous !== document.body && !previous.isConnected) undoRef.current?.focus();
    const hover = window.matchMedia('(hover: hover)').matches;
    let timer = 0;
    const check = () => {
      const node = ref.current;
      const busy =
        node &&
        (node.querySelector(':focus-visible') !== null || (hover && node.matches(':hover')));
      if (busy) timer = window.setTimeout(check, 2000);
      else hide();
    };
    timer = window.setTimeout(check, VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [shown, hide]);

  function undo(removed: RemovedJob) {
    // Only a keyboard (or Chromium click) leaves focus on Undo; a Safari click leaves it on body,
    // and then focus stays where it is.
    const inside = ref.current?.contains(document.activeElement);
    const result = undoRemove();
    if (result !== 'ok') {
      setFailed({ for: removed, reason: result });
      return;
    }
    setRestored(`Restored “${removed.job.title}”.`);
    // Wait a frame so the restored row exists before focusing its link.
    if (inside) requestAnimationFrame(() => restoreFocus(returnFocus.current, removed.job.id));
  }

  useEffect(() => {
    if (!restored) return;
    const timer = window.setTimeout(() => setRestored(''), 5000);
    return () => window.clearTimeout(timer);
  }, [restored]);

  const message = !shown
    ? restored
    : failed?.for === shown
      ? FAILED[failed.reason]
      : `Removed “${shown.job.title}”.`;

  return (
    <div ref={ref} className={shown ? styles.toast : styles.idle} data-undo-toast="">
      <p id={messageId} role="status" className={styles.message}>
        {message}
      </p>
      {shown && (
        <>
          <button
            ref={undoRef}
            type="button"
            className={styles.undo}
            aria-describedby={messageId}
            onClick={() => undo(shown)}
          >
            Undo
          </button>
          <button type="button" className={styles.close} aria-label="Dismiss" onClick={hide}>
            <X size={16} aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
}
