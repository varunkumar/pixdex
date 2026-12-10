import { MantineProvider } from '@mantine/core';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { theme } from '../../../theme';
import { AlbumPicker } from '../AlbumPicker';

const wrapper = ({ children }: { children: ReactNode }) => (
  <MantineProvider theme={theme} env="test">
    {children}
  </MantineProvider>
);

describe('AlbumPicker', () => {
  it('a re-render keeps the option that the arrow keys selected', async () => {
    const onAdd = vi.fn();
    const props = { albums: [], names: ['Park', 'Parade'], loaded: new Map(), max: 10, onAdd, onRemove: vi.fn() };
    const { rerender } = render(<AlbumPicker {...props} />, { wrapper });
    const input = screen.getByPlaceholderText('Add an album…');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'pa' } });
    await screen.findByRole('option', { name: 'Parade' });
    fireEvent.keyDown(input, { key: 'ArrowDown', code: 'ArrowDown' });
    rerender(<AlbumPicker {...props} loaded={new Map()} />);
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    expect(onAdd).toHaveBeenCalledWith('Parade');
  });
});
