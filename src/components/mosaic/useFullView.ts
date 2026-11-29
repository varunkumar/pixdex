import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

/** The controls hide after this time without input. */
export const QUIET_AFTER_MS = 3000;

/**
 * The full screen view of the show. It asks the browser for a true full screen where there is one (not on an iPhone),
 * and hides the controls while nothing happens.
 */
export function useFullView(show: RefObject<HTMLDivElement | null>) {
  const [full, setFull] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const timer = useRef(0);

  const leave = useCallback(() => {
    setFull(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, []);

  const toggle = () => {
    if (full) return leave();
    setQuiet(false);
    setFull(true);
    // A refusal keeps the view inside the page.
    void show.current?.requestFullscreen?.().catch(() => {});
  };

  /** Starts the wait before the controls hide. */
  const arm = useCallback(() => {
    window.clearTimeout(timer.current);
    const wait = () => {
      timer.current = window.setTimeout(() => {
        // An open panel or menu stays.
        if (show.current?.querySelector('[aria-expanded="true"]')) wait();
        else setQuiet(true);
      }, QUIET_AFTER_MS);
    };
    wait();
  }, [show]);

  useEffect(() => {
    if (!full) return;
    const wake = () => {
      setQuiet(false);
      arm();
    };
    arm();
    // The window, because the focus can be on the dialog.
    const events = ['pointermove', 'pointerdown', 'keydown', 'focusin'] as const;
    for (const event of events) window.addEventListener(event, wake);
    // The browser can leave by itself, with Escape or a gesture.
    const onChange = () => {
      if (!document.fullscreenElement) setFull(false);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      for (const event of events) window.removeEventListener(event, wake);
      document.removeEventListener('fullscreenchange', onChange);
      window.clearTimeout(timer.current);
    };
  }, [full, arm]);

  // Closing the show leaves the full screen.
  useEffect(() => () => void (document.fullscreenElement && document.exitFullscreen().catch(() => {})), []);

  return { full, quiet: full && quiet, toggle, leave };
}
