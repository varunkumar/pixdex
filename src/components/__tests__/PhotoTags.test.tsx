import { render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { describe, expect, it } from 'vitest';
import { makePhoto } from '../../test/fixtures';
import PhotoTags from '../PhotoTags';

const show = (overrides = {}, palette: { hex: string; name: string; share: number }[] = []) =>
  render(
    <MantineProvider>
      <PhotoTags photo={makePhoto({ subjects: [], tags: [], patterns: [], ...overrides })} palette={palette} />
    </MantineProvider>
  );

describe('PhotoTags', () => {
  it('renders no row for empty lists', () => {
    show();
    for (const label of ['Subjects', 'Tags', 'Patterns', 'Colors', 'Species']) {
      expect(screen.queryByLabelText(label)).toBeNull();
    }
  });

  it('shows tags and patterns as chips', () => {
    show({ tags: ['big cat'], patterns: ['stripes'] });
    expect(screen.getByLabelText('Tags')).toHaveTextContent('big cat');
    expect(screen.getByLabelText('Patterns')).toHaveTextContent('stripes');
  });

  it('shows a swatch with a name and hex, and hides Colors for an empty palette', () => {
    const { unmount } = show({}, [{ hex: '#E08BB0', name: 'Pink', share: 0.6 }]);
    expect(screen.getByRole('img', { name: 'Pink, #E08BB0' })).toBeInTheDocument();
    unmount();
    show();
    expect(screen.queryByLabelText('Colors')).toBeNull();
  });

  it('shows the season and the environment', () => {
    show({ season: 'winter', environment: 'Dry deciduous forest.' });
    expect(screen.getByText(/winter/i)).toBeInTheDocument();
    expect(screen.getByText('Dry deciduous forest.')).toBeInTheDocument();
  });
});
