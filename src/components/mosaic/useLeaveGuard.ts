import { useCallback, useEffect, useState } from 'react';
import { useBlocker } from 'react-router-dom';

export interface LeaveGuard {
  /** The question is on screen. */
  asking: boolean;
  stay(): void;
  leave(): void;
  /** Runs an action that loses the work. It asks first, if there is work to lose. */
  confirm(action: () => void): void;
}

/**
 * Asks before the viewer loses unsaved work: on a change of page, on a given action, and on reload or tab close,
 * where the browser shows its own question. An iPhone shows nothing on reload or tab close. The router allows one
 * such guard at a time.
 */
export function useLeaveGuard(unsaved: boolean, discard: () => void): LeaveGuard {
  // A change of the search parameters stays on the page.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => unsaved && currentLocation.pathname !== nextLocation.pathname
  );
  const [pending, setPending] = useState<(() => void) | null>(null);
  const blocked = blocker.state === 'blocked';
  // Work that is safe now needs no question: the page stays, and the question goes.
  if (!unsaved && pending) setPending(null);
  useEffect(() => {
    if (!unsaved && blocker.state === 'blocked') blocker.reset();
  }, [unsaved, blocker]);

  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  const confirm = useCallback(
    (action: () => void) => {
      if (unsaved) setPending(() => action);
      else action();
    },
    [unsaved]
  );

  return {
    asking: unsaved && (blocked || pending !== null),
    stay() {
      setPending(null);
      if (blocker.state === 'blocked') blocker.reset();
    },
    leave() {
      // First the page change: a discard makes the work safe, and a safe page resets the blocker.
      if (blocker.state === 'blocked') blocker.proceed();
      setPending(null);
      discard();
      pending?.();
    },
    confirm,
  };
}
