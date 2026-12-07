import type { StageTimings } from '../processFile';

/** The log text that the Drive and the Google Photos indexers share. */

/** A throughput summary line at most this often (and once at the end). */
export const SUMMARY_LOG_INTERVAL_MS = 5 * 60 * 1000;
/** The rolling rate is measured over the last this many indexed photos. */
export const ROLLING_WINDOW = 20;

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  if (m < 60) return `${m}m${String(total % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m`;
}

/** e.g. `analyze 62.1s rate 8.0s caption 3.2s ...`; zero-time stages (species off, faces off) are left out. */
export function formatStages(stages: StageTimings): string {
  return (Object.entries(stages) as Array<[string, number]>)
    .filter(([, ms]) => ms > 0)
    .map(([name, ms]) => `${name} ${(ms / 1000).toFixed(1)}s`)
    .join(' ');
}

export function formatMB(bytes: number | undefined): string {
  return bytes === undefined ? '? MB' : `${(bytes / 1048576).toFixed(1)} MB`;
}
