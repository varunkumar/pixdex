import { useCallback, useEffect, useRef, useState } from 'react';
import { workerApiClient } from '../services/api/WorkerApiClient';
import type { JourneyBody } from './types';

const SAVE_DELAY = 1500;

export type SaveState = 'saved' | 'pending' | 'failed';

/**
 * Loads a journey and saves it: one PUT 1.5 s after the last change, at once with `saveNow` (before Play or Video),
 * and on page hide or unmount. The last write wins (one creator, no conflict check).
 */
export function useJourney(id: string) {
  const [body, setBody] = useState<JourneyBody | null>(null);
  const [hiddenAlbums, setHiddenAlbums] = useState<string[]>([]);
  const [error, setError] = useState(false);
  const [save, setSave] = useState<SaveState>('saved');
  const latest = useRef<JourneyBody | null>(null);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let live = true;
    workerApiClient.getJourney(id).then(
      (j) => {
        if (!live) return;
        const b = { title: j.title, albums: j.albums, data: j.data };
        latest.current = b;
        setBody(b);
        setHiddenAlbums(j.hiddenAlbums);
      },
      () => live && setError(true)
    );
    return () => {
      live = false;
    };
  }, [id]);

  const saveNow = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!dirty.current || !latest.current) return;
    dirty.current = false;
    try {
      await workerApiClient.saveJourney(id, latest.current);
      if (!dirty.current) setSave('saved');
    } catch {
      dirty.current = true;
      setSave('failed');
    }
  }, [id]);

  const update = useCallback(
    (fn: (b: JourneyBody) => JourneyBody) => {
      if (!latest.current) return;
      const next = fn(latest.current);
      // No change (for example a move to the same place): no save.
      if (next === latest.current) return;
      latest.current = next;
      setBody(next);
      dirty.current = true;
      setSave('pending');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void saveNow(), SAVE_DELAY);
    },
    [saveNow]
  );

  useEffect(() => {
    const onHide = () => void saveNow();
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      void saveNow();
    };
  }, [saveNow]);

  return { body, hiddenAlbums, setHiddenAlbums, error, save, update, saveNow };
}
