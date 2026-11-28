import { ActionIcon, Group, Tooltip } from '@mantine/core';
import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { MdClose, MdOpenInFull } from 'react-icons/md';
import { MOSAIC_PHOTO_TRANSITION } from '../../mosaic/board';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import type { Picked } from './MosaicStage';

/** The widest card, the same as in the style sheet. */
const CARD_PX = 520;

/** Where the card starts and ends its movement: the place and size of the tile. */
function fromTile({ x, y, size }: Picked): CSSProperties {
  const width = Math.min(0.8 * Math.min(window.innerWidth, window.innerHeight), CARD_PX);
  return {
    '--from-x': `${x - window.innerWidth / 2}px`,
    '--from-y': `${y - window.innerHeight / 2}px`,
    '--from-scale': String(size / width),
  } as CSSProperties;
}

/** Preview of one tile: the whole thumbnail, with icons to open the photo or to close. */
export default function TileCard({
  picked,
  onClose,
  onOpen,
}: {
  picked: Picked | null;
  onClose: () => void;
  onOpen: (id: string) => void;
}): ReactElement | null {
  // The last tile stays in the closed card, so the card can move back to it.
  const [shown, setShown] = useState(picked);
  if (picked && picked !== shown) setShown(picked);
  const dialog = useRef<HTMLDialogElement>(null);
  const open = picked !== null;

  useEffect(() => {
    const element = dialog.current;
    if (!element || !open) return;
    element.showModal();
    // Closing gives the focus back.
    return () => element.close();
  }, [open]);

  if (!shown) return null;
  const { photo } = shown;
  return (
    <dialog
      ref={dialog}
      className="pdx-mosaic-card"
      aria-label="Photo preview"
      style={fromTile(shown)}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      onClick={(event) => {
        // A click on the backdrop has the dialog as its target, at a point outside its box.
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        const { clientX: x, clientY: y } = event;
        if (x < box.left || x > box.right || y < box.top || y > box.bottom) onClose();
      }}
    >
      <img
        src={workerApiClient.thumbnailUrl(photo)}
        alt="Selected photo"
        className="pdx-mosaic-card-picture"
        style={{ viewTransitionName: MOSAIC_PHOTO_TRANSITION }}
        onClick={() => onOpen(photo.id)}
      />
      <Group justify="center" gap="lg" mt="xs">
        <Tooltip label="Open photo" withinPortal={false}>
          <ActionIcon size="xl" radius="xl" aria-label="Open photo" onClick={() => onOpen(photo.id)}>
            <MdOpenInFull size={22} />
          </ActionIcon>
        </Tooltip>
        <Tooltip label="Close" withinPortal={false}>
          <ActionIcon size="xl" radius="xl" variant="subtle" color="gray.0" aria-label="Close" onClick={onClose}>
            <MdClose size={22} />
          </ActionIcon>
        </Tooltip>
      </Group>
    </dialog>
  );
}
