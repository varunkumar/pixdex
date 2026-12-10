import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { workerApiClient } from '../../services/api/WorkerApiClient';
import { blankJourney } from '../stops';
import { useJourney } from '../useJourney';

const JOURNEY = { id: 'j1', ...blankJourney(['A']), hiddenAlbums: [] };

describe('useJourney', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(workerApiClient, 'getJourney').mockResolvedValue(JOURNEY);
    vi.spyOn(workerApiClient, 'saveJourney').mockResolvedValue();
  });
  afterEach(() => vi.useRealTimers());

  it('autosave debounces to one PUT', async () => {
    const { result } = renderHook(() => useJourney('j1'));
    await waitFor(() => expect(result.current.body).toBeTruthy());
    vi.useFakeTimers();
    act(() => result.current.update((b) => ({ ...b, title: 'One' })));
    act(() => vi.advanceTimersByTime(1000));
    act(() => result.current.update((b) => ({ ...b, title: 'Two' })));
    act(() => vi.advanceTimersByTime(1000));
    expect(workerApiClient.saveJourney).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(600));
    expect(workerApiClient.saveJourney).toHaveBeenCalledTimes(1);
    expect(vi.mocked(workerApiClient.saveJourney).mock.calls[0][1].title).toBe('Two');
  });

  it('saves at once with saveNow, and then not again', async () => {
    const { result } = renderHook(() => useJourney('j1'));
    await waitFor(() => expect(result.current.body).toBeTruthy());
    vi.useFakeTimers();
    act(() => result.current.update((b) => ({ ...b, title: 'Now' })));
    await act(() => result.current.saveNow());
    expect(workerApiClient.saveJourney).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTime(2000));
    expect(workerApiClient.saveJourney).toHaveBeenCalledTimes(1);
  });

  it('saves on page hide', async () => {
    const { result } = renderHook(() => useJourney('j1'));
    await waitFor(() => expect(result.current.body).toBeTruthy());
    act(() => result.current.update((b) => ({ ...b, title: 'Hide' })));
    await act(async () => window.dispatchEvent(new Event('pagehide')));
    expect(workerApiClient.saveJourney).toHaveBeenCalledWith('j1', expect.objectContaining({ title: 'Hide' }));
  });

  it('does not save when nothing changed', async () => {
    const { result } = renderHook(() => useJourney('j1'));
    await waitFor(() => expect(result.current.body).toBeTruthy());
    await act(() => result.current.saveNow());
    expect(workerApiClient.saveJourney).not.toHaveBeenCalled();
  });

  it('an update that returns the same body does not save', async () => {
    const { result } = renderHook(() => useJourney('j1'));
    await waitFor(() => expect(result.current.body).toBeTruthy());
    vi.useFakeTimers();
    act(() => result.current.update((b) => b));
    await act(async () => vi.advanceTimersByTime(3000));
    expect(workerApiClient.saveJourney).not.toHaveBeenCalled();
    expect(result.current.save).not.toBe('pending');
  });
});
