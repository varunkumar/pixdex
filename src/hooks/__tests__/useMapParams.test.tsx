import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation, useNavigationType } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { useMapParams } from '../useMapParams';

const wrapperAt = (url: string) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>;
  };

const useAll = () => ({ map: useMapParams(), loc: useLocation(), nav: useNavigationType() });

describe('useMapParams', () => {
  it('reads filters and at from the URL', () => {
    const { result } = renderHook(useAll, { wrapper: wrapperAt('/map?album=Kanha&people=a1&at=12.5,77.6,9') });
    expect(result.current.map).toMatchObject({ album: 'Kanha', people: ['a1'], known: [], at: { lat: 12.5, lon: 77.6, zoom: 9 } });
  });

  it('gives a null at for a bad value', () => {
    const { result } = renderHook(useAll, { wrapper: wrapperAt('/map?at=oops') });
    expect(result.current.map.at).toBeNull();
  });

  it('setFilters writes the filter, drops at, and pushes', () => {
    const { result } = renderHook(useAll, { wrapper: wrapperAt('/map?at=1,2,3') });
    act(() => result.current.map.setFilters({ album: 'A' }));
    expect(result.current.loc.search).toBe('?album=A');
    expect(result.current.nav).toBe('PUSH');
  });

  it('setAt replaces the entry', () => {
    const { result } = renderHook(useAll, { wrapper: wrapperAt('/map?album=A') });
    act(() => result.current.map.setAt({ lat: 1.5, lon: 2.5, zoom: 3 }));
    expect(result.current.loc.search).toBe('?album=A&at=1.5%2C2.5%2C3.00');
    expect(result.current.nav).toBe('REPLACE');
  });
});
