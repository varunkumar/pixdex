import { fireEvent, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { makePhoto } from '../../test/fixtures';
import PhotoTags from '../PhotoTags';

const show = (overrides = {}, palette: { hex: string; name: string; share: number }[] = []) =>
  render(
    <MemoryRouter>
      <MantineProvider>
        <PhotoTags photo={makePhoto({ subjects: [], tags: [], patterns: [], ...overrides })} palette={palette as never} />
      </MantineProvider>
    </MemoryRouter>,
  );

describe('PhotoTags', () => {
  it('renders no row for empty lists', () => {
    show();
    for (const label of ['Tags', 'Colors', 'Species']) {
      expect(screen.queryByLabelText(label)).toBeNull();
    }
  });

  it('merges subjects and tags into one Tags row without repeats', () => {
    show({ subjects: ['Tiger', 'forest'], tags: ['tiger', 'big cat'] });
    const row = screen.getByLabelText('Tags');
    expect(row).toHaveTextContent('Tiger');
    expect(row).toHaveTextContent('big cat');
    expect(screen.getAllByText(/^tiger$/i)).toHaveLength(1);
    expect(screen.queryByLabelText('Patterns')).toBeNull();
  });

  it('shows four tags and a toggle for the rest', () => {
    const tags = ['a1', 'b2', 'c3', 'd4', 'e5', 'f6', 'g7', 'h8'];
    show({ tags });
    expect(screen.queryByText('e5')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+4 more' }));
    expect(screen.getByText('h8')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fewer' }));
    expect(screen.queryByText('e5')).toBeNull();
  });

  it('shows the common species name, with the scientific name and score in the label', () => {
    show({ species: [{ common: 'Tufted gray langur', scientific: 'Semnopithecus priam', score: 0.92 }] });
    expect(screen.getByText('Tufted gray langur')).toBeInTheDocument();
    expect(screen.queryByText(/Semnopithecus/)).toBeNull();
    expect(screen.getByLabelText('Tufted gray langur · Semnopithecus priam · 92%')).toBeInTheDocument();
  });

  it('shows a swatch that links to its color search, and hides Colors for an empty palette', () => {
    const { unmount } = show({}, [{ hex: '#E08BB0', name: 'Pink', share: 60 }]);
    expect(screen.getByRole('link', { name: 'Search Pink photos (60%, #E08BB0)' })).toHaveAttribute('href', '/search?colors=pink');
    unmount();
    show();
    expect(screen.queryByLabelText('Colors')).toBeNull();
  });

  it('shows the season but not the scene text', () => {
    show({ season: 'winter', environment: 'Dry deciduous forest.' });
    expect(screen.getByText(/winter/i)).toBeInTheDocument();
    expect(screen.queryByText('Dry deciduous forest.')).toBeNull();
  });
});
