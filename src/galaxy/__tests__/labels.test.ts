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
    expect([...shown.keys()].sort()).toEqual(['below', 'beside', 'large']);
  });

  it('hides a name that lies on another face', () => {
    const faces = [
      { id: 'own', x: 100, y: 70, r: 30 },
      { id: 'other', x: 300, y: 110, r: 30 },
    ];
    const shown = pickLabels(
      [
        { id: 'own', x: 100, y: 102, width: 60, priority: 1 },
        { id: 'covering', x: 300, y: 100, width: 60, priority: 9 },
        { id: 'edge', x: 360, y: 100, width: 60, priority: 2 },
      ],
      faces
    );
    expect([...shown.keys()].sort()).toEqual(['edge', 'own']);
  });

  it('uses the second place of a name when the first one is not free', () => {
    const faces = [{ id: 'other', x: 100, y: 110, r: 30 }];
    const shown = pickLabels([{ id: 'own', x: 100, y: 100, other: 20, width: 60, priority: 1 }], faces);
    expect(shown.get('own')).toBe(20);
  });

  it('shows nothing for no names', () => {
    expect(pickLabels([]).size).toBe(0);
  });
});
