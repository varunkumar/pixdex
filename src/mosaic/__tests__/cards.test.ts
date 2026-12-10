import { describe, expect, it, vi } from 'vitest';
import type { FrameSource } from '../capture';
import { CARD_MS, longerEnd, withCards } from '../cards';

function setup(o: Partial<Parameters<typeof withCards>[1]> = {}) {
  const texts: [string, number][] = [];
  const drawn: number[] = [];
  const context = {
    globalAlpha: 1,
    fillStyle: '' as unknown,
    font: '',
    textAlign: '',
    textBaseline: '',
    fillRect: vi.fn(),
    fillText(text: string) {
      texts.push([text, context.globalAlpha]);
    },
    createLinearGradient: () => ({ addColorStop() {} }),
    drawImage: vi.fn(),
  };
  const source: FrameSource = { canvas: { width: 100, height: 100 } as OffscreenCanvas, draw: (t) => void drawn.push(t), destroy: vi.fn() };
  const canvas = { width: 100, height: 100, getContext: () => context } as unknown as OffscreenCanvas;
  const wrapped = withCards(source, { showMs: 4000, canvas: () => canvas, ...o });
  return { wrapped, source, canvas, context, texts, drawn };
}

describe('withCards', () => {
  it('draws the intro card, then the show from its start, then the end card', () => {
    const { wrapped, canvas, context, texts, drawn } = setup({ introMs: CARD_MS, endMs: CARD_MS, subtitle: 'People Galaxy' });
    expect(wrapped.canvas).toBe(canvas);
    wrapped.draw(0);
    expect(drawn).toEqual([]);
    expect(texts.map(([t]) => t)).toEqual(['PixdeX', 'People Galaxy']);
    texts.length = 0;
    wrapped.draw(CARD_MS + 10);
    expect(drawn).toEqual([10]);
    expect(context.drawImage).toHaveBeenCalledTimes(1);
    expect(texts).toEqual([]);
    wrapped.draw(CARD_MS + 4000 + 1000);
    expect(texts).toEqual([['PixdeX', 1]]);
  });

  it('puts the end line under the name on the end card only', () => {
    const { wrapped, texts } = setup({ introMs: CARD_MS, endMs: CARD_MS, subtitle: 'Trip', endSubtitle: '© OSM' });
    wrapped.draw(0);
    expect(texts.map(([t]) => t)).toEqual(['PixdeX', 'Trip']);
    texts.length = 0;
    wrapped.draw(CARD_MS + 4000 + 1000);
    expect(texts.map(([t]) => t)).toEqual(['PixdeX', '© OSM']);
  });

  it('fades the end card in over the last frame of the show', () => {
    const { wrapped, texts, drawn } = setup({ endMs: CARD_MS });
    wrapped.draw(4000 + 150);
    expect(drawn).toEqual([3999]);
    expect(texts[0][1]).toBeCloseTo(0.5);
  });

  it('draws over the frames of the show only, and keeps the plain show without cards', () => {
    const over = vi.fn();
    const { wrapped, drawn } = setup({ over });
    wrapped.draw(5000);
    expect(drawn).toEqual([5000]);
    expect(over).toHaveBeenCalledWith(expect.anything(), 5000, 100);
  });

  it('frees the source', () => {
    const { wrapped, source } = setup();
    wrapped.destroy();
    expect(source.destroy).toHaveBeenCalled();
  });
});

describe('a wide video', () => {
  it('keeps the size of the source and centres the card', () => {
    const places: number[][] = [];
    const context = {
      globalAlpha: 1, fillStyle: '' as unknown, font: '', textAlign: '', textBaseline: '', fillRect: vi.fn(),
      fillText: (_: string, x: number, y: number) => void places.push([x, y]),
      createLinearGradient: () => ({ addColorStop() {} }), drawImage: vi.fn(),
    };
    const canvas = vi.fn((width: number, height: number) => ({ width, height, getContext: () => context }) as unknown as OffscreenCanvas);
    const source: FrameSource = { canvas: { width: 3840, height: 2160 } as OffscreenCanvas, draw: vi.fn(), destroy: vi.fn() };
    withCards(source, { showMs: 1000, introMs: CARD_MS, subtitle: 'Trip', canvas }).draw(0);
    expect(canvas).toHaveBeenCalledWith(3840, 2160);
    expect(context.fillRect).toHaveBeenCalledWith(0, 0, 3840, 2160);
    expect(places[0]).toEqual([1920, 2160 * 0.47]);
  });

  it('prepares the show frame under each moment', async () => {
    const prepare = vi.fn(async () => {});
    const { wrapped } = setup({ introMs: CARD_MS, endMs: CARD_MS });
    expect(wrapped.prepare).toBeUndefined();
    const source: FrameSource = { canvas: { width: 10, height: 10 } as OffscreenCanvas, draw: vi.fn(), destroy: vi.fn(), prepare };
    const canvas = () => ({ width: 10, height: 10, getContext: () => ({}) }) as unknown as OffscreenCanvas;
    const carded = withCards(source, { showMs: 4000, introMs: CARD_MS, endMs: CARD_MS, canvas });
    for (const t of [0, CARD_MS + 10, CARD_MS + 4500]) await carded.prepare!(t);
    expect(prepare.mock.calls).toEqual([[0], [10], [3999]]);
  });
});

describe('longerEnd', () => {
  it('adds the card to the time of the last face', () => {
    expect(longerEnd([3000, 5000], CARD_MS)).toEqual([3000, 6500]);
  });
});
