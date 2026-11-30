// `photos.date_time` is the date and time of the camera clock, `YYYY-MM-DDTHH:MM:SS`, with no time zone.
// An older agent sends that clock read as India time and saved as UTC (a `Z` value). Convert it back.
const OLD_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const OLD_OFFSET_MS = 330 * 60_000;

/** The camera time of an ingested date. Other text stays as it is. */
export function cameraTime(value: string): string {
  if (!OLD_UTC.test(value)) return value;
  const time = Date.parse(value);
  return Number.isNaN(time) ? value : new Date(time + OLD_OFFSET_MS).toISOString().slice(0, 19);
}
