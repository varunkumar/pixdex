import { MantineProvider } from '@mantine/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import PhotoDescription from '../PhotoDescription';

const show = (text: string) =>
  render(
    <MantineProvider>
      <PhotoDescription text={text} />
    </MantineProvider>,
  );

describe('PhotoDescription', () => {
  it('has no toggle for a short text', () => {
    show('Two monkeys in a tree.');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('toggles a long text, and keeps the full text in the page', () => {
    const text = 'word '.repeat(60).trim();
    show(text);
    expect(screen.getByText(text)).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'More' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Less' })).toHaveAttribute('aria-expanded', 'true');
  });
});
