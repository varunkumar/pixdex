import { knownFilterSql, MAX_FILTER_PEOPLE } from './known';
import type { Scope } from './visibility';

/**
 * A photo has a GPS fix when both coordinates are set and are not 0,0 (0,0 is what some cameras write for "no fix").
 * Same rule as WITH_GPS in insights/places.ts.
 */
export const WITH_GPS_SQL = (alias: string): string =>
  `${alias}.latitude IS NOT NULL AND ${alias}.longitude IS NOT NULL AND NOT (${alias}.latitude = 0 AND ${alias}.longitude = 0)`;

// Shared album/people filters, same shape as /search. All values are bound.
export function scopeSql(album: string | undefined, people: string[], known: string[], access: Scope) {
  let sql = '';
  const params: unknown[] = [];
  if (album) {
    sql += ` AND photos.album = ?`;
    params.push(album);
  }
  if (people.length > 0) {
    sql += ` AND photos.id IN (SELECT photo_id FROM faces WHERE person_id IN (${people.map(() => '?').join(',')}) AND assign_status IN ('auto','confirmed') GROUP BY photo_id HAVING COUNT(DISTINCT person_id) = ?)`;
    params.push(...people, people.length);
  }
  const k = knownFilterSql(known);
  sql += k.sql;
  params.push(...k.params);
  sql += access.sql;
  params.push(...access.params);
  return { sql, params };
}

export function parsePeople(raw: string | undefined): string[] {
  return [
    ...new Set(
      (raw ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean)
    ),
  ].slice(0, MAX_FILTER_PEOPLE);
}
