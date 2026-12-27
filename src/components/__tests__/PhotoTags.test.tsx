import { fireEvent, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { makePhoto } from '../../test/fixtures';
import PhotoTags from '../PhotoTags';

const show = (overrides = {}, palette: { hex: string; name: string; share: number }[] = []) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <MantineProvider>
          <PhotoTags photo={makePhoto({ subjects: [], tags: [], patterns: [], ...overrides })} palette={palette as never} />
        </MantineProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe('PhotoTags', () => {
  it('gives an owner an "Add species" button on a photo with no species', () => {
    show();
    expect(screen.getByRole('button', { name: 'Add species' })).toBeInTheDocument();
  });

  it('renders no row for empty lists', () => {
    show({ canEdit: false });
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

  it('shows an edit button on the species row for an owner, not for a viewer', () => {
    const species = [{ common: 'Tiger', scientific: 'Panthera tigris', score: 0.9 }];
    const { unmount } = show({ species, canEdit: true });
    expect(screen.getByRole('button', { name: 'Add species' })).toBeInTheDocument();
    unmount();
    show({ species, canEdit: false });
    expect(screen.queryByRole('button', { name: 'Add species' })).toBeNull();
  });

  it('shows an owner species as edited, with no percentage', () => {
    show({
      species: [{ common: 'Tiger', scientific: 'Panthera tigris', score: 1 }],
      overrides: { shortCaption: null, subjects: null, tags: null, species: [{ common: 'Tiger', scientific: 'Panthera tigris', score: 1 }] },
    });
    expect(screen.getByText('edited')).toBeInTheDocument();
    expect(screen.getByLabelText('Tiger · Panthera tigris')).toBeInTheDocument();
  });

  it('shows no "Not an animal" label, and keeps the row with the add button for the owner so they can reset it', () => {
    show({ species: [], canEdit: true, overrides: { shortCaption: null, subjects: null, tags: null, species: [] } });
    expect(screen.getByLabelText('Species')).not.toHaveTextContent('Not an animal');
    expect(screen.getByRole('button', { name: 'Add species' })).toBeInTheDocument();
  });

  it('hides the species row of a "Not an animal" photo from a viewer who cannot edit', () => {
    show({ species: [], canEdit: false, overrides: { shortCaption: null, subjects: null, tags: null, species: [] } });
    expect(screen.queryByLabelText('Species')).not.toBeInTheDocument();
  });
});
