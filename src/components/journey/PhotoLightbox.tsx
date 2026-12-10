import { ActionIcon, Button, Group, Text } from '@mantine/core';
import { useEffect, useRef } from 'react';
import { MdChevronLeft, MdChevronRight, MdClose } from 'react-icons/md';
import { MAX_PICKS } from '../../journey/types';

export interface LightboxPhoto {
  id: string;
  url: string;
}

interface Props {
  photos: LightboxPhoto[];
  index: number;
  /** The picked photo ids of the stop, in pick order. */
  picks: string[];
  onIndex: (index: number) => void;
  onPick: (id: string) => void;
  onClose: () => void;
}

/** A large preview of the photos of a stop: ‹ › and the arrow keys page through, and the stop picks or drops the photo. */
export function PhotoLightbox({ photos, index, picks, onIndex, onPick, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  const photo = photos[index];
  if (!photo) return null;
  const go = (step: number) => onIndex((index + step + photos.length) % photos.length);
  const at = picks.indexOf(photo.id);
  // MAX_PICKS is 2, so a full stop replaces its 2nd pick (see togglePick).
  const label = at >= 0 ? 'Remove pick' : picks.length < MAX_PICKS ? 'Pick for this stop' : 'Pick (replaces the 2nd)';
  const many = photos.length > 1;
  return (
    <dialog
      ref={ref}
      className="pdx-journey-lightbox"
      aria-label="Photo preview"
      {...({ closedby: 'any' } as object)}
      onClose={(e) => {
        // A late close event from React's second mount in development arrives when the dialog is open again.
        if (!e.currentTarget.open) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          go(e.key === 'ArrowLeft' ? -1 : 1);
        }
      }}
    >
      <div className="pdx-journey-lightbox-frame">
        {photo.url ? <img src={photo.url} alt="" /> : <div className="pdx-journey-lightbox-empty" />}
        {at >= 0 && <span className="pdx-journey-pick-badge pdx-journey-pick-badge-big">{at + 1}</span>}
      </div>
      <Group justify="space-between" gap="xs" mt="xs" wrap="nowrap">
        <Group gap={4} wrap="nowrap">
          {many && (
            <ActionIcon variant="default" aria-label="Previous photo" onClick={() => go(-1)}>
              <MdChevronLeft />
            </ActionIcon>
          )}
          <Text size="sm" aria-live="polite">
            {index + 1} of {photos.length}
          </Text>
          {many && (
            <ActionIcon variant="default" aria-label="Next photo" onClick={() => go(1)}>
              <MdChevronRight />
            </ActionIcon>
          )}
        </Group>
        <Group gap="xs" wrap="nowrap">
          <Button size="xs" variant={at >= 0 ? 'default' : 'filled'} onClick={() => onPick(photo.id)}>
            {label}
          </Button>
          <ActionIcon variant="subtle" aria-label="Close" onClick={() => ref.current?.close()}>
            <MdClose />
          </ActionIcon>
        </Group>
      </Group>
    </dialog>
  );
}
