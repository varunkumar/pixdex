import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { DEFAULT_FRAMING, frameStyle, type Framing, type Size } from '../../services/framing';
import { heroHash, loadHero } from '../../services/heroImage';
import type { SpeciesSummary } from '../../types/api';
import { FramingSurface, FramingToolbar } from '../HeroFraming';

interface Props {
  scientific: string;
  cover: SpeciesSummary['cover'];
  /** The species name, for the picture's text. */
  label: string;
  onDone: () => void;
}

/**
 * Edit mode of a species cover: the original (the thumbnail while it loads, or when there is none) in a square frame
 * that the viewer drags and zooms. The original comes from the browser store under a species key, so an album with
 * the same name never shares it.
 */
const SpeciesCoverEditor = ({ scientific, cover, label, onDone }: Props) => {
  const queryClient = useQueryClient();
  const hash = heroHash(cover.thumbnailUrl);
  const { data: image } = useQuery({
    queryKey: ['species-cover-original', scientific, hash],
    queryFn: () => loadHero(`species:${scientific}`, hash ?? '', cover.photoId),
    enabled: hash !== null,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
  const [natural, setNatural] = useState<Size | null>(null);
  const [framing, setFraming] = useState<Framing>(cover.framing ?? DEFAULT_FRAMING);
  // The object URL lives exactly as long as the <img> showing this blob.
  const showImage = useCallback(
    (element: HTMLImageElement | null) => {
      if (!element || !image) return;
      const url = URL.createObjectURL(image);
      element.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [image]
  );

  const save = useMutation({
    mutationFn: () => workerApiClient.setSpeciesCoverFraming(scientific, cover.photoId, framing),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['species'] });
      onDone();
    },
  });

  return (
    <div className="pdx-species-edit">
      <div className="pdx-species-cover pdx-species-cover-edit">
        <img
          key={image ? 'original' : 'thumbnail'}
          ref={image ? showImage : undefined}
          src={image ? undefined : workerApiClient.thumbnailUrl(cover)}
          alt={`Cover photo of ${label}`}
          style={frameStyle(framing)}
          onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
        />
        {natural && <FramingSurface framing={framing} natural={natural} disabled={save.isPending} onChange={setFraming} />}
      </div>
      <FramingToolbar
        framing={framing}
        saving={save.isPending}
        error={save.error}
        onChange={setFraming}
        onSave={() => save.mutate()}
        onCancel={onDone}
      />
    </div>
  );
};

export default SpeciesCoverEditor;
