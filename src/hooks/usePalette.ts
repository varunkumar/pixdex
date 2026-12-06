import { useQuery } from '@tanstack/react-query';
import { loadPalette, type Swatch } from '../services/palette';

/** The photo's dominant colors, read once in the browser from its thumbnail. Empty while loading or on failure. */
export function usePalette(photoId: string, src: string | null): Swatch[] {
  const { data } = useQuery({
    queryKey: ['palette', photoId],
    queryFn: () => loadPalette(src as string),
    enabled: src !== null,
    staleTime: Infinity,
    gcTime: 10 * 60 * 1000,
  });
  return data ?? [];
}
