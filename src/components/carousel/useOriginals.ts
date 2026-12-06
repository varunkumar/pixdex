import { useEffect, useRef, useState } from 'react';
import { originalPath } from '../../services/originals';

/** A photo must stay this long before its original loads, so that quick steps load none. */
export const REST_MS = 250;
/** An original with no answer by now counts as failed, so the show goes on. */
export const SLOW_MS = 30_000;

type Status = 'ready' | 'failed';
type Load = { image: HTMLImageElement; slow: number };

const cancel = (load: Load) => {
  window.clearTimeout(load.slow);
  load.image.src = '';
};

/**
 * Loads and decodes the originals of `ids` only (the current and the next photo), and cancels the others. Tells for
 * each id whether its original can show, cannot, or is not there yet.
 */
export function useOriginals(ids: string[]): (id: string) => Status | undefined {
  const [status, setStatus] = useState<Record<string, Status>>({});
  // A photo that left and comes back loads again. Adjusted during render, before anything is shown.
  if (Object.keys(status).some((id) => !ids.includes(id)))
    setStatus(Object.fromEntries(Object.entries(status).filter(([id]) => ids.includes(id))));

  const loads = useRef(new Map<string, Load>());
  const wanted = JSON.stringify(ids);
  useEffect(() => {
    const list = JSON.parse(wanted) as string[];
    const held = loads.current;
    for (const [id, load] of held) {
      if (list.includes(id)) continue;
      cancel(load);
      held.delete(id);
    }
    const rest = window.setTimeout(() => {
      for (const id of list) {
        if (held.has(id)) continue;
        const image = new Image();
        const settle = (result: Status) => {
          // A cancelled load says nothing, and the first answer counts.
          if (held.get(id) !== load || !load.slow) return;
          window.clearTimeout(load.slow);
          load.slow = 0;
          setStatus((before) => ({ ...before, [id]: result }));
        };
        const load: Load = {
          image,
          slow: window.setTimeout(() => {
            settle('failed');
            image.src = '';
          }, SLOW_MS),
        };
        held.set(id, load);
        image.src = originalPath(id);
        void image.decode().then(
          () => settle('ready'),
          () => settle('failed')
        );
      }
    }, REST_MS);
    return () => window.clearTimeout(rest);
  }, [wanted]);

  useEffect(() => {
    const held = loads.current;
    return () => {
      for (const load of held.values()) cancel(load);
      held.clear();
    };
  }, []);

  return (id) => status[id];
}
