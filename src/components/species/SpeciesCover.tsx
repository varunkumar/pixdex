import { DEFAULT_FRAMING, frameStyle } from '../../services/framing';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import type { SpeciesSummary } from '../../types/api';

interface Props {
  cover: SpeciesSummary['cover'];
  /** Side of the square, in pixels. */
  size: number;
  eager?: boolean;
}

/** The species cover as a square: the thumbnail with the viewer's saved framing. The box hides the zoomed part. */
const SpeciesCover = ({ cover, size, eager = true }: Props) => (
  <div className="pdx-species-cover" style={{ width: size, height: size }}>
    <img
      src={workerApiClient.thumbnailUrl(cover)}
      alt=""
      loading={eager ? undefined : 'lazy'}
      style={frameStyle(cover.framing ?? DEFAULT_FRAMING)}
    />
  </div>
);

export default SpeciesCover;
