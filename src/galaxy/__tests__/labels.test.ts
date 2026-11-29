import { describe, expect, it } from 'vitest';
import { pickLabels } from '../labels';

describe('pickLabels', () => {
  it('shows the most important of the names that would cover each other', () => {
    const shown = pickLabels([
      { id: 'small', x: 100, y: 100, width: 60, priority: 10 },
      { id: 'large', x: 110, y: 105, width: 60, priority: 30 },
      { id: 'beside', x: 175, y: 105, width: 60, priority: 5 },
      { id: 'below', x: 100, y: 130, width: 60, priority: 1 },
    ]);
    expect([...shown].sort()).toEqual(['below', 'beside', 'large']);
  });

  it('shows nothing for no names', () => {
    expect(pickLabels([]).size).toBe(0);
  });
});
