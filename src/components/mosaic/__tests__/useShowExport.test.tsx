import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithRouter } from '../../../test/renderWithProviders';
import { useShowExport } from '../useShowExport';

const support = vi.hoisted(() => ({ hasWebGpu: vi.fn(), videoChoice: vi.fn() }));
vi.mock('../../../mosaic/support', () => support);
vi.mock('../../../mosaic/videoStore', () => ({ removeVideoFiles: vi.fn(async () => {}) }));

const APP_UA = 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 PixdeXApp/1';
const CHOICE = { width: 1080, height: 1080, bitrate: 1, codec: 'avc1' };

/** Shows what the hook gives, as text. */
function Probe() {
  const e = useShowExport({ frames: () => null, time: () => 0, video: () => ({ faces: 0, holds: [] }), changes: 0 });
  return (
    <p data-testid="probe" data-save={typeof e.savePicture} data-download={typeof e.download}>
      {e.choice ? 'video' : 'no video'}
    </p>
  );
}
const probe = () => screen.getByTestId('probe');
const render = () => renderWithRouter([{ path: '/', element: <Probe /> }], ['/']);

function canShare(answer: boolean | undefined) {
  Object.defineProperty(navigator, 'canShare', {
    configurable: true,
    value: answer === undefined ? undefined : vi.fn(() => answer),
  });
}

beforeEach(() => {
  support.videoChoice.mockResolvedValue(CHOICE);
});
afterEach(() => {
  vi.restoreAllMocks();
  canShare(undefined);
});

describe('useShowExport', () => {
  it('gives save and download handlers in a browser', async () => {
    render();
    await screen.findByText('video');
    expect(probe()).toHaveAttribute('data-save', 'function');
    expect(probe()).toHaveAttribute('data-download', 'function');
  });

  describe('in the PixdeX app (the web view blocks blob: saves)', () => {
    beforeEach(() => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(APP_UA));

    it('gives no save picture and no download handler', async () => {
      canShare(true);
      render();
      await screen.findByText('video');
      expect(probe()).toHaveAttribute('data-save', 'undefined');
      expect(probe()).toHaveAttribute('data-download', 'undefined');
    });

    it('gives no video choice when the app cannot share a video file', async () => {
      canShare(false);
      render();
      await waitFor(() => expect(support.videoChoice).toHaveBeenCalled());
      await act(async () => {});
      expect(screen.getByText('no video')).toBeInTheDocument();
    });
  });
});
