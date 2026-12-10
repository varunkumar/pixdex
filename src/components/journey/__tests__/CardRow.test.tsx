import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CARDS } from '../../../journey/timeline';
import { renderWithProviders } from '../../../test/renderWithProviders';
import { CardRow } from '../CardRow';

const photos = [
  { id: 'p1', url: '', label: 'stop 1' },
  { id: 'p2', url: '', label: 'stop 2' },
];

function open(onChange = vi.fn(), card = DEFAULT_CARDS.open) {
  renderWithProviders(<CardRow which="open" card={card} title="Malaysia" sub="23–28 Jun 2012" stats="5 stops · 412 km" photos={photos} onChange={onChange} />);
  return onChange;
}

describe('CardRow', () => {
  it('is closed by default and shows a summary', () => {
    open();
    expect(screen.getByRole('button', { name: /Opening card/ })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText('Title')).toBeNull();
    expect(screen.getByText(/Malaysia · 2 s/)).toBeInTheDocument();
  });

  it('edits the title, the subtitle and the time; an empty title goes back to the default', () => {
    const onChange = open(vi.fn(), { ...DEFAULT_CARDS.open, text: 'Old' });
    fireEvent.click(screen.getByRole('button', { name: /Opening card/ }));
    expect(screen.getByLabelText('Title')).toHaveAttribute('placeholder', 'Malaysia');
    expect(screen.getByLabelText('Subtitle')).toHaveAttribute('placeholder', '23–28 Jun 2012');
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Road trip' } });
    expect(onChange).toHaveBeenLastCalledWith({ text: 'Road trip' });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith({ text: null });
    fireEvent.click(screen.getByRole('radio', { name: '3 s' }));
    expect(onChange).toHaveBeenLastCalledWith({ seconds: 3 });
  });

  it('the switch turns the card off, and an off card has no settings', () => {
    const onChange = open();
    fireEvent.click(screen.getByRole('switch', { name: 'Show the opening card' }));
    expect(onChange).toHaveBeenLastCalledWith({ on: false });
  });

  it('an off card hides its settings', () => {
    open(vi.fn(), { ...DEFAULT_CARDS.open, on: false });
    expect(screen.queryByRole('button', { name: /Opening card/ })).toBeNull();
    expect(screen.getByText('Off')).toBeInTheDocument();
  });

  it('picks another photo for the opening card', () => {
    const onChange = open();
    fireEvent.click(screen.getByRole('button', { name: /Opening card/ }));
    expect(screen.getByText('The photo of stop 1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.click(screen.getByRole('button', { name: 'Photo of stop 2' }));
    expect(onChange).toHaveBeenLastCalledWith({ photoId: 'p2' });
  });

  it('the closing card has a text with its default, and no photo', () => {
    renderWithProviders(<CardRow which="close" card={DEFAULT_CARDS.close} title="Malaysia" sub="" stats="5 stops · 412 km · 5 days" photos={photos} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Closing card/ }));
    expect(screen.getByLabelText('Text')).toHaveAttribute('placeholder', 'Until next time');
    expect(screen.getByText('5 stops · 412 km · 5 days')).toBeInTheDocument();
    expect(screen.queryByText(/The photo of/)).toBeNull();
  });
});
