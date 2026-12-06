import { ActionIcon, Tooltip } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useState, type MouseEvent } from 'react';
import { TbHeart, TbHeartFilled } from 'react-icons/tb';
import { useToggleFavorite } from '../services/favorites';

interface Props {
  photo: { id: string; favorite?: boolean };
  /** `tile` is the dark round button over a photo. `detail` sits on the page surface. */
  variant?: 'tile' | 'detail';
}

/**
 * The heart that adds or removes the caller's own favourite. It shows only when the Worker sent the flag (the user can
 * use it). The new state shows at once and holds until the photo's own flag changes, so a list that does not
 * re-render still shows the right heart. A failed write puts the old state back and tells the user.
 */
const FavoriteButton = ({ photo, variant = 'tile' }: Props) => {
  const toggle = useToggleFavorite();
  // `base` is the flag the user saw when they clicked: a different flag later means the data caught up.
  const [pending, setPending] = useState<{ base: boolean; value: boolean } | null>(null);
  if (photo.favorite === undefined) return null;

  const on = pending && pending.base === photo.favorite ? pending.value : photo.favorite;
  const label = on ? 'Remove from Favourites' : 'Add to Favourites';

  const onClick = (e: MouseEvent) => {
    // The button sits inside a tile that links to the photo and, in pick mode, picks it.
    e.preventDefault();
    e.stopPropagation();
    const value = !on;
    setPending({ base: photo.favorite!, value });
    toggle.mutate(
      { id: photo.id, on: value },
      {
        onError: (err) => {
          setPending(null);
          notifications.show({ color: 'red', message: err instanceof Error ? err.message : 'Could not save' });
        },
      }
    );
  };

  return (
    <Tooltip label={label}>
      <ActionIcon
        variant={variant === 'tile' ? 'filled' : 'subtle'}
        color={variant === 'tile' ? 'dark' : 'red'}
        size={variant === 'tile' ? 'md' : 'lg'}
        aria-label={label}
        aria-pressed={on}
        onClick={onClick}
      >
        {on ? <TbHeartFilled aria-hidden color="var(--mantine-color-red-6)" /> : <TbHeart aria-hidden />}
      </ActionIcon>
    </Tooltip>
  );
};

export default FavoriteButton;
