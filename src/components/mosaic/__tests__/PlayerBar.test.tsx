import { MantineProvider } from '@mantine/core';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createPlayer, type Player } from '../../../mosaic/player';
import { duration, holdStart } from '../../../mosaic/timeline';
import type { PersonSummary, SerializedFace } from '../../../types/api';
import PlayerBar from '../PlayerBar';

const person = (id: string, name: string, photoCount: number) =>
  ({ id, name, photoCount, cover: { id: `c-${id}`, thumbnailUrl: '/thumbnails/h', bbox: { x: 0, y: 0, w: 1, h: 1 } } as SerializedFace }) as PersonSummary;
const PEOPLE = [person('a', 'Asha', 31), person('b', 'Bina', 1), person('c', 'Chitra', 6)];

function mount({ t = 4000, reduced = false, start = true } = {}) {
  const player: Player = createPlayer({ faces: 3, t, paused: false, reduced });
  if (start) player.start(0);
  const onRemove = vi.fn();
  const view = render(
    <MantineProvider env="test">
      <PlayerBar
        player={player}
        people={PEOPLE}
        nameOf={(id) => PEOPLE.find((p) => p.id === id)!.name!}
        fixed="a"
        onRemove={onRemove}
        actions={<button>Extra</button>}
      />
    </MantineProvider>
  );
  return { ...view, player, onRemove };
}
const slider = () => screen.getByRole('slider', { name: 'Timeline' });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('PlayerBar', () => {
  it('shows only from the start of the flight', () => {
    const { player } = mount({ start: false });
    expect(screen.queryByRole('slider')).toBeNull();
    act(() => player.start(0));
    expect(slider()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Extra' })).toBeInTheDocument();
  });

  it('names only the person of the moment', () => {
    const { player } = mount();
    expect(screen.getByRole('button', { name: 'People: Asha' })).toBeInTheDocument();
    expect(screen.queryByText('Bina')).toBeNull();
    act(() => player.goTo(1, 0));
    expect(screen.getByText('Bina')).toBeInTheDocument();
    expect(screen.queryByText('Asha')).toBeNull();
  });

  it('lists the people with their photo counts, to jump to one or remove an added one', async () => {
    const { player, onRemove } = mount();
    click('People: Asha');
    const list = await screen.findByRole('dialog');
    expect(within(list).getByText('31 photos')).toBeInTheDocument();
    expect(within(list).getByText('1 photo')).toBeInTheDocument();
    expect(within(list).queryByRole('button', { name: 'Remove Asha' })).toBeNull();
    fireEvent.click(within(list).getByRole('button', { name: 'Remove Bina' }));
    expect(onRemove).toHaveBeenCalledWith('b');
    fireEvent.click(within(list).getByRole('button', { name: 'Show Chitra' }));
    expect(player.get().t).toBe(holdStart(2));
  });

  it('closes the list with Escape without a close of the page', async () => {
    mount();
    click('People: Asha');
    const list = await screen.findByRole('dialog');
    const handled = !fireEvent.keyDown(within(list).getByRole('button', { name: 'Show Bina' }), { key: 'Escape' });
    expect(handled).toBe(true);
    expect(screen.getByRole('button', { name: 'People: Asha' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('plays and pauses', () => {
    const { player } = mount();
    click('Pause');
    expect(player.get().paused).toBe(true);
    click('Play');
    expect(player.get().paused).toBe(false);
  });

  it('has no play button with reduced motion', () => {
    mount({ reduced: true });
    expect(screen.queryByRole('button', { name: /Play|Pause/ })).toBeNull();
    expect(slider()).toBeInTheDocument();
  });

  it('tells the time as text and as a slider value', () => {
    mount();
    expect(screen.getByText('0:04 / 0:21')).toBeInTheDocument();
    expect(slider()).toHaveValue('4000');
    expect(slider()).toHaveAttribute('max', String(duration(3)));
    expect(slider()).toHaveAttribute('aria-valuetext', 'Asha, 0:04 of 0:21');
  });

  it('has one block for the intro and one for each person, sized by time', () => {
    const { container } = mount();
    const widths = [...container.querySelectorAll<HTMLElement>('.pdx-mosaic-blocks > span')].map((b) => b.style.flexGrow);
    expect(widths).toEqual(['2500', '6200', '6200', '6200']);
  });

  it('seeks while the viewer drags, and holds the time until the end of the drag', () => {
    const { player } = mount();
    fireEvent.pointerDown(slider());
    expect(player.get().scrubbing).toBe(true);
    fireEvent.change(slider(), { target: { value: '10550' } });
    expect(player.get().t).toBe(10550);
    fireEvent.pointerUp(slider());
    expect(player.get().scrubbing).toBe(false);
    fireEvent.pointerDown(slider());
    fireEvent.pointerCancel(slider());
    expect(player.get().scrubbing).toBe(false);
    fireEvent.change(slider(), { target: { value: String(duration(3)) } });
    expect(player.get().t).toBe(duration(3) - 1);
  });

  it('captures the pointer, so a drag that ends outside the timeline still ends', () => {
    const { player } = mount();
    const capture = vi.fn();
    Object.assign(slider(), { setPointerCapture: capture });
    // jsdom has no PointerEvent, so the id goes on the event by hand.
    const down = new MouseEvent('pointerdown', { bubbles: true });
    Object.assign(down, { pointerId: 7 });
    fireEvent(slider(), down);
    expect(capture).toHaveBeenCalledWith(7);
    expect(player.get().scrubbing).toBe(true);
  });

  it('leaves the left and right keys to the page, and keeps Home and End', () => {
    mount();
    expect(fireEvent.keyDown(slider(), { key: 'ArrowLeft' })).toBe(false);
    expect(fireEvent.keyDown(slider(), { key: 'End' })).toBe(true);
  });
});
