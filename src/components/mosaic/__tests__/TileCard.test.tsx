import { act, fireEvent, screen } from '@testing-library/react';
import { useLayoutEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../test/renderWithProviders';
import TileCard from '../TileCard';
import type { Picked } from '../MosaicStage';

const picked: Picked = { photo: { id: 'p1', thumbnailUrl: '/thumbnails/h1' }, x: 100, y: 200, size: 11 };

const show = (value: Picked | null = picked) => {
  const onClose = vi.fn();
  const onOpen = vi.fn();
  const view = renderWithProviders(<TileCard picked={value} onClose={onClose} onOpen={onOpen} />);
  return { ...view, onClose, onOpen };
};
const picture = () => document.querySelector('dialog img')!;

/** The pictures that the card loads on its own. The test says when each one is decoded. */
let loads: { current: () => string; url: string; ok: () => Promise<void>; fail: () => Promise<void> }[] = [];
beforeEach(() => {
  loads = [];
  vi.stubGlobal(
    'Image',
    class {
      private address = '';
      private settle!: { ok: () => void; fail: () => void };
      get src() {
        return this.address;
      }
      set src(value: string) {
        this.address = value;
      }
      decode() {
        const done = new Promise<void>((ok, fail) => (this.settle = { ok, fail: () => fail(new Error('broken')) }));
        loads.push({
          url: this.address,
          current: () => this.address,
          ok: () => act(async () => this.settle.ok()),
          fail: () => act(async () => this.settle.fail()),
        });
        return done;
      }
    }
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('TileCard', () => {
  it('shows nothing without a picked tile', () => {
    show(null);
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('is a modal dialog with the whole thumbnail and two icon buttons', () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
    show();
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog', { name: 'Photo preview' })).toHaveAttribute('open');
    expect(picture()).toHaveAttribute('src', '/api/thumbnails/h1');
    expect((picture() as HTMLElement).style.getPropertyValue('view-transition-name')).toBe('pdx-mosaic-photo');
    expect(screen.getByRole('button', { name: 'Open photo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });

  it('opens the photo from the button and from the picture', () => {
    const { onOpen, onClose } = show();
    fireEvent.click(screen.getByRole('button', { name: 'Open photo' }));
    fireEvent.click(picture());
    expect(onOpen.mock.calls).toEqual([['p1'], ['p1']]);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes from the button, from Escape and from a click outside', () => {
    const { onClose } = show();
    const dialog = screen.getByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    const cancel = new Event('cancel', { cancelable: true });
    fireEvent(dialog, cancel);
    expect(cancel.defaultPrevented).toBe(true);
    // jsdom gives the dialog an empty box, so this point is outside it.
    fireEvent.click(dialog, { clientX: 5, clientY: 5 });
    expect(onClose).toHaveBeenCalledTimes(3);
    // A click inside the card is not a click outside.
    fireEvent.click(screen.getByRole('button', { name: 'Close' }).parentElement!, { clientX: 5, clientY: 5 });
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('closes the dialog when the tile is no longer picked, and keeps it for the way back', () => {
    const { rerender } = renderCard(picked);
    rerender(null);
    const dialog = document.querySelector('dialog')!;
    expect(dialog).not.toHaveAttribute('open');
    expect(dialog.querySelector('img')).toHaveAttribute('src', '/api/thumbnails/h1');
  });

  it('shows the thumbnail first, then the decoded original', async () => {
    show();
    expect(picture()).toHaveAttribute('src', '/api/thumbnails/h1');
    expect(loads.map((l) => l.url)).toEqual(['/api/originals/p1']);
    await loads[0].ok();
    expect(picture()).toHaveAttribute('src', '/api/originals/p1');
  });

  it('loads no original without a picked tile', () => {
    show(null);
    expect(loads).toEqual([]);
  });

  it('keeps the thumbnail when the original fails, with no message', async () => {
    show();
    await loads[0].fail();
    expect(picture()).toHaveAttribute('src', '/api/thumbnails/h1');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('stops the load on close', async () => {
    const { rerender } = renderCard(picked);
    rerender(null);
    expect(loads[0].current()).toBe('');
    await loads[0].ok();
    expect(picture()).toHaveAttribute('src', '/api/thumbnails/h1');
  });

  it('never shows the original of an earlier card', async () => {
    const { rerender } = renderCard(picked);
    rerender(null);
    rerender({ ...picked, photo: { id: 'p2', thumbnailUrl: '/thumbnails/h2' } });
    await loads[0].ok();
    expect(picture()).toHaveAttribute('src', '/api/thumbnails/h2');
    await loads[1].ok();
    expect(picture()).toHaveAttribute('src', '/api/originals/p2');
  });

  it('keeps the sharp picture on the way back to the tile', async () => {
    const { rerender } = renderCard(picked);
    await loads[0].ok();
    rerender(null);
    expect(picture()).toHaveAttribute('src', '/api/originals/p1');
  });
});

/** A card that the test can change, with the same providers. */
function renderCard(first: Picked) {
  let set!: (value: Picked | null) => void;
  function Host() {
    const [value, setValue] = useState<Picked | null>(first);
    useLayoutEffect(() => {
      set = setValue;
    }, []);
    return <TileCard picked={value} onClose={() => {}} onOpen={() => {}} />;
  }
  renderWithProviders(<Host />);
  return { rerender: (value: Picked | null) => act(() => set(value)) };
}

describe('TileCard without originals', () => {
  it('keeps the thumbnail and loads nothing', () => {
    renderWithProviders(<TileCard picked={picked} original={false} onClose={() => {}} onOpen={() => {}} />);
    expect(picture()).toHaveAttribute('src', '/api/thumbnails/h1');
    expect(loads).toEqual([]);
  });
});
