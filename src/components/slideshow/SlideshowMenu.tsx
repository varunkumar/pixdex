import { ActionIcon, Menu } from '@mantine/core';
import { MdAutoAwesomeMotion, MdSlideshow, MdViewCarousel } from 'react-icons/md';
import { Link } from 'react-router-dom';
import { hasWebGpu } from '../../mosaic/support';
import { MIN_SLIDESHOW_PHOTOS } from '../../slideshow/timeline';

/** The two shows of an album: the carousel of all photos, and the slideshow of picked photos. */
export default function SlideshowMenu(props: { album: string; photoCount: number; onCreate: () => void }) {
  if (props.photoCount < 1) return null;
  return (
    <Menu position="bottom-end">
      <Menu.Target>
        <ActionIcon size="lg" variant="light" aria-label="Slideshow" title="Slideshow">
          <MdSlideshow size={20} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item
          component={Link}
          to={`/albums/${encodeURIComponent(props.album)}/carousel`}
          state={{ fromApp: true }}
          leftSection={<MdViewCarousel size={18} />}
        >
          Play all photos
        </Menu.Item>
        {hasWebGpu() && props.photoCount >= MIN_SLIDESHOW_PHOTOS && (
          <Menu.Item leftSection={<MdAutoAwesomeMotion size={18} />} onClick={props.onCreate}>
            Create slideshow
          </Menu.Item>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}
