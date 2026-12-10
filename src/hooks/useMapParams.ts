import { useSearchParams } from 'react-router-dom';
import { parsePeopleSelection } from '../services/peopleSelection';
import { formatAt, parseAt, type MapView } from '../map/points';

interface FilterPatch {
  album?: string;
  people?: string[];
  known?: string[];
}

/**
 * Map page state that lives in the URL: the filters, and the camera in `at=lat,lon,zoom`. A filter change pushes one
 * history entry and drops `at`, so the map fits the new points. A camera move replaces the entry.
 */
export function useMapParams() {
  const [params, setParams] = useSearchParams();
  const album = params.get('album') ?? '';
  const { people, known } = parsePeopleSelection(params.get('people'), params.get('known'));
  const at = parseAt(params.get('at'));

  const write = (patch: Record<string, string | null>, replace: boolean) => {
    // Read the live URL, so two writes in one tick do not drop each other.
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(patch)) {
          if (value === null || value === '') next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace }
    );
  };

  const setFilters = (patch: FilterPatch) =>
    write(
      {
        ...(patch.album !== undefined && { album: patch.album }),
        ...(patch.people !== undefined && { people: patch.people.join(',') }),
        ...(patch.known !== undefined && { known: patch.known.join(',') }),
        at: null,
      },
      false
    );

  const setAt = (v: MapView) => write({ at: formatAt(v) }, true);

  return { album, people, known, at, setFilters, setAt };
}
