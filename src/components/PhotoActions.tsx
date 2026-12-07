import { Button, Group, Tooltip } from '@mantine/core';
import { TbAlbum, TbArrowsMaximize, TbCloud, TbMapPin, TbPhoto } from 'react-icons/tb';
import { Link } from 'react-router-dom';
import { mapsUrl } from '../services/exif';
import { getDriveUrl, getGooglePhotosUrl, getOriginalUrl } from '../services/originals';
import type { SerializedPhoto } from '../types/api';

const external = { target: '_blank', rel: 'noopener noreferrer' } as const;

/**
 * The links people use most: the original, Drive or Google Photos, the album and the map. Each shows only when it has a target.
 * Below 480px only the icons show (see `.pdx-action-label`), so every link keeps its own accessible name.
 */
const PhotoActions = ({ photo }: { photo: SerializedPhoto }) => {
  const originalUrl = getOriginalUrl(photo);
  const driveUrl = getDriveUrl(photo);
  const googlePhotosUrl = getGooglePhotosUrl(photo);
  const map = mapsUrl(photo);
  const albumHref = photo.album ? `/albums/${encodeURIComponent(photo.album)}` : null;
  if (!originalUrl && !driveUrl && !googlePhotosUrl && !map && !albumHref) return null;

  return (
    <Group gap="xs" data-testid="photo-actions">
      {originalUrl && (
        <Tooltip label="View original">
          <Button
            component="a"
            href={originalUrl}
            {...external}
            variant="default"
            size="sm"
            aria-label="View original"
            leftSection={<TbArrowsMaximize size={20} aria-hidden />}
          >
            <span className="pdx-action-label">Original</span>
          </Button>
        </Tooltip>
      )}
      {driveUrl && (
        <Tooltip label="Open in Google Drive">
          <Button
            component="a"
            href={driveUrl}
            {...external}
            variant="default"
            size="sm"
            aria-label="Open in Google Drive"
            leftSection={<TbCloud size={20} aria-hidden />}
          >
            <span className="pdx-action-label">Drive</span>
          </Button>
        </Tooltip>
      )}
      {googlePhotosUrl && (
        <Tooltip label="Open in Google Photos">
          <Button
            component="a"
            href={googlePhotosUrl}
            {...external}
            variant="default"
            size="sm"
            aria-label="Open in Google Photos"
            leftSection={<TbPhoto size={20} aria-hidden />}
          >
            <span className="pdx-action-label">Photos</span>
          </Button>
        </Tooltip>
      )}
      {albumHref && (
        <Tooltip label={`Go to album ${photo.album}`}>
          <Button
            component={Link}
            to={albumHref}
            variant="default"
            size="sm"
            aria-label={photo.album ?? 'Album'}
            leftSection={<TbAlbum size={20} aria-hidden />}
          >
            <span className="pdx-action-label">{photo.album}</span>
          </Button>
        </Tooltip>
      )}
      {map && (
        <Tooltip label="View on map">
          <Button
            component="a"
            href={map}
            {...external}
            variant="default"
            size="sm"
            aria-label="View on map"
            leftSection={<TbMapPin size={20} aria-hidden />}
          />
        </Tooltip>
      )}
    </Group>
  );
};

export default PhotoActions;
