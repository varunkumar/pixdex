/**
 * Keeps the screen awake while a video is made: a phone that sleeps stops the work. The browser drops the lock when
 * the page hides, so a visible page asks again. A refusal changes nothing. Returns the release.
 */
export function keepAwake(): () => void {
  const locks = navigator.wakeLock;
  if (!locks) return () => {};
  let held: Promise<WakeLockSentinel | null> = Promise.resolve(null);
  const ask = () => {
    if (!document.hidden) held = locks.request('screen').catch(() => null);
  };
  ask();
  document.addEventListener('visibilitychange', ask);
  return () => {
    document.removeEventListener('visibilitychange', ask);
    void held.then((lock) => lock?.release()).catch(() => {});
  };
}
