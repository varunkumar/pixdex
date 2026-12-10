import { useQuery } from '@tanstack/react-query';
import { loadPalette, swatchesFromStored, type Swatch } from '../services/palette';

/**
 * The photo's dominant colors. The stored ones come with the photo read. Only when the read says they are not stored
 * yet (`null`) does the browser read them once from the thumbnail. `undefined` (a search row, not the photo read
 * yet) gives an empty list, so no image is read for nothing. Empty while loading or on failure.
 */
export function usePalette(photoId: string, src: string | null, stored: { name: string; hex: string; share: number }[] | null | undefined): Swatch[] {
  const pending = stored === null;
  const { data } = useQuery({
    queryKey: ['palette', photoId],
    queryFn: () => loadPalette(src as string),
    enabled: pending && src !== null,
    staleTime: Infinity,
    gcTime: 10 * 60 * 1000,
  });
  if (pending) return data ?? [];
  return stored ? swatchesFromStored(stored) : [];
}
