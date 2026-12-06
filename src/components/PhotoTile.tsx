import type { ReactNode } from 'react';
import { TbSparkles } from 'react-icons/tb';
import { Link } from 'react-router-dom';
import { workerApiClient } from '../services/api/WorkerApiClient';
import { formatPhotoDate } from '../services/exif';
import { photoCaption } from '../services/text';
import type { SerializedPhoto } from '../types/api';
import FavoriteButton from './FavoriteButton';
import { photoRatio } from './masonry';

const MAX_TILE_TAGS = 3;

interface PhotoTileProps {
  photo: SerializedPhoto;
  /** Always-visible status badges (Cover, Auto), drawn in the top left corner. */
  badges?: ReactNode;
  /** A small marker drawn before the title in the hover text (an icon with its own label); touch shows a plain sparkle in the caption line. */
  mark?: ReactNode;
  /** Owner controls, drawn in the top right corner (outside the link). */
  actions?: ReactNode;
  /** The shape to lay the tile out in; defaults to the photo's stored size. */
  ratio?: number;
  /** Load the thumbnail at once: for a tile in the first row, which is on screen when the page opens. */
  eager?: boolean;
  /** Called with the thumbnail's real size once it has loaded. */
  onThumbnailSize?: (width: number, height: number) => void;
  /** Extra one-line explanation (AI results), shown in the overlay and replacing the caption line tail. */
  note?: string;
  /** Search results span albums: show the album name (chip in the overlay, tail of the caption line). */
  showAlbum?: boolean;
  /** Pick mode: a tap picks the photo and does not open it. */
  pick?: { number: number | null; full: boolean; onToggle: () => void };
}

/**
 * Image-first tile. Hover-capable devices get a compact overlay: the album chip at the top (Search), then the title with
 * its date on one line and a single row of tags (or the AI note) at the bottom; touch devices get one caption line
 * under the image. Both are always in the DOM, CSS (`@media (hover: ...)`) picks which one is visible.
 */
const PhotoTile = ({ photo, badges, mark, actions, ratio, eager = false, onThumbnailSize, note, showAlbum = false, pick }: PhotoTileProps) => {
  const caption = photoCaption(photo);
  const date = formatPhotoDate(photo.dateTime);
  const album = showAlbum ? photo.album : null;
  const tail = note ?? album ?? date;
  const tags = photo.tags.slice(0, MAX_TILE_TAGS);
  const label = date ? `${caption}, ${date}` : caption;
  const image = (
    <img
      src={workerApiClient.thumbnailUrl(photo)}
      alt={caption}
      loading={eager ? 'eager' : 'lazy'}
      className="pdx-tile-img"
      onLoad={(e) => onThumbnailSize?.(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
    />
  );

  return (
    <div className="pdx-tile-item">
      <div className="pdx-tile" style={{ aspectRatio: ratio ?? photoRatio(photo) }}>
        {!pick ? (
          <Link to={`/photos/${photo.id}`} className="pdx-tile-link" aria-label={label}>
            {image}
          </Link>
        ) : pick.number === null && pick.full ? (
          // The list is full: this tile cannot be added, so it is no control.
          <div className="pdx-tile-link">{image}</div>
        ) : (
          <button
            type="button"
            className="pdx-tile-link pdx-tile-pick"
            aria-label={label}
            aria-pressed={pick.number !== null}
            onClick={pick.onToggle}
          >
            {image}
            {pick.number !== null && <span className="pdx-tile-number">{pick.number}</span>}
          </button>
        )}
        <div className="pdx-tile-overlay">
          {album && <span className="pdx-tile-album">{album}</span>}
          <div className="pdx-tile-info">
            <div className="pdx-tile-line">
              {mark}
              <b>{caption}</b>
              {date && <span className="pdx-tile-date">{date}</span>}
            </div>
            {/* One detail row: an AI note explains the match, otherwise the first few tags. */}
            {note ? (
              <span className="pdx-tile-detail">{note}</span>
            ) : (
              tags.length > 0 && <span className="pdx-tile-detail">{tags.map((t) => `#${t}`).join(' ')}</span>
            )}
          </div>
        </div>
        {badges && <div className="pdx-tile-badges">{badges}</div>}
        {/* The heart is a control too, so in pick mode (the tile is one button) it stays out. */}
        {(actions || (!pick && photo.favorite !== undefined)) && (
          <div className="pdx-tile-actions">
            {!pick && <FavoriteButton photo={photo} />}
            {actions}
          </div>
        )}
      </div>
      <div className="pdx-tile-cap">
        {mark && <TbSparkles size={11} aria-hidden className="pdx-tile-cap-mark" />}
        <span>{caption}</span>
        {tail && (
          <>
            {' · '}
            <span>{tail}</span>
          </>
        )}
      </div>
    </div>
  );
};

export default PhotoTile;
