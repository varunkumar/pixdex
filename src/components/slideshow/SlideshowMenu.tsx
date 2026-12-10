import { ActionIcon, Menu } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { MdAutoAwesomeMotion, MdMap, MdPlace, MdSlideshow, MdViewCarousel } from 'react-icons/md';
import { Link, useNavigate } from 'react-router-dom';
import { blankJourney } from '../../journey/stops';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { hasWebGpu } from '../../mosaic/support';
import { FAVOURITES_ALBUM } from '../../services/favorites';
import { MIN_SLIDESHOW_PHOTOS } from '../../slideshow/timeline';

/**
 * The shows of an album: the carousel of all photos, the slideshow of picked photos, the journey video on a map, and
 * the photo map (only when the album has photos with GPS).
 */
export default function SlideshowMenu(props: { album: string; photoCount: number; hasGps?: boolean; onCreate: () => void }) {
  const navigate = useNavigate();
  if (props.photoCount < 1) return null;
  const journey = async () => {
    try {
      navigate(`/journeys/${encodeURIComponent(await workerApiClient.createJourney(blankJourney([props.album])))}`);
    } catch (err) {
      notifications.show({ color: 'red', message: `Could not create the journey. ${err instanceof Error ? err.message : ''}` });
    }
  };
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
        {props.album !== FAVOURITES_ALBUM && (
          <Menu.Item leftSection={<MdMap size={18} />} onClick={() => void journey()}>
            Journey video
          </Menu.Item>
        )}
        {props.hasGps && (
          <Menu.Item component={Link} to={`/map?album=${encodeURIComponent(props.album)}`} leftSection={<MdPlace size={18} />}>
            Map
          </Menu.Item>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}
