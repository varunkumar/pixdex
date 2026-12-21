import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import SpeciesCover from '../SpeciesCover';

vi.mock('../../../services/api/WorkerApiClient', () => ({
  workerApiClient: { thumbnailUrl: (f: { thumbnailUrl: string }) => `/api${f.thumbnailUrl}` },
}));

const cover = { photoId: 'p1', thumbnailUrl: '/thumbnails/h1' };

describe('SpeciesCover', () => {
  it('frames the thumbnail with the saved framing', () => {
    render(<SpeciesCover cover={{ ...cover, framing: { x: 20, y: 70, zoom: 2 } }} size={112} />);
    const img = screen.getByRole('presentation');
    expect(img).toHaveAttribute('src', '/api/thumbnails/h1');
    expect(img.style.objectPosition).toBe('20% 70%');
    expect(img.style.transform).toBe('scale(2)');
  });

  it('centres the thumbnail at 1x without a framing', () => {
    render(<SpeciesCover cover={cover} size={72} />);
    const img = screen.getByRole('presentation');
    expect(img.style.objectPosition).toBe('50% 50%');
    expect(img.style.transform).toBe('scale(1)');
  });

  it('is a square of the given size that hides the zoomed part', () => {
    const { container } = render(<SpeciesCover cover={cover} size={72} />);
    const box = container.firstElementChild as HTMLElement;
    expect(box.style.width).toBe('72px');
    expect(box.style.height).toBe('72px');
    expect(box.className).toContain('pdx-species-cover');
  });
});
