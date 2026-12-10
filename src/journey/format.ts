import { fmtKm } from './overlay';
import { legSeconds } from './timeline';
import type { JourneyLeg, LegMode } from './types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2012-06-23T09:12:00" gives "23 Jun 2012, 09:12". The camera time has no zone, so it is not converted. */
export function fmtWhen(iso: string | null): string | null {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(iso) : null;
  if (!m) return null;
  const day = `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
  return m[4] ? `${day}, ${m[4]}:${m[5]}` : day;
}

export const MODE_ICON: Record<LegMode, string> = { walk: '🚶', car: '🚗', train: '🚆', flight: '✈️' };

/** The leg line of a closed stop row. `retry` marks an approximate route that the editor tries again. */
export function legLine(leg: JourneyLeg, pace: number, placed: boolean): { text: string; retry: boolean } {
  const icon = MODE_ICON[leg.mode];
  if (!placed) return { text: `${icon} needs both places`, retry: false };
  if (!leg.line.length) return { text: `${icon} finding the route…`, retry: false };
  const seconds = Math.round(legSeconds(leg) * pace * 10) / 10;
  const text = `${icon} ${leg.approx ? '~' : ''}${fmtKm(leg.km)} · ${seconds} s to the next stop`;
  return leg.approx ? { text: `${text} · approximate route, trying again…`, retry: true } : { text, retry: false };
}
