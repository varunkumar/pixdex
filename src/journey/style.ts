import type { StyleSpecification } from 'maplibre-gl';

export type Theme = 'light' | 'dark';

/** Map styles, tried in order. The plain style needs no network: a background under our own lines and pins. */
export const PROVIDERS = [
  {
    id: 'openfreemap',
    name: 'OpenFreeMap',
    light: 'https://tiles.openfreemap.org/styles/liberty',
    dark: 'https://tiles.openfreemap.org/styles/dark',
  },
  {
    id: 'versatiles',
    name: 'VersaTiles',
    light: 'https://tiles.versatiles.org/assets/styles/colorful/style.json',
    dark: 'https://tiles.versatiles.org/assets/styles/colorful-dark/style.json',
  },
] as const;

export const ATTRIBUTION = '© OpenStreetMap contributors, OpenFreeMap';

/** The map credit for the provider that answered. The plain map has no map data, so it has no credit. */
export function creditOf(provider: (typeof PROVIDERS)[number]['id'] | 'plain'): string | null {
  const found = PROVIDERS.find((p) => p.id === provider);
  return found ? `© OpenStreetMap contributors, ${found.name}` : null;
}

export const plainStyle = (theme: Theme): StyleSpecification => ({
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': theme === 'dark' ? '#1d2129' : '#e8edf2' } }],
});

/** Layer id to paint changes. In the stock OpenFreeMap dark style, land and water are almost the same colour. */
const NIGHT: Record<string, Record<string, unknown>> = {
  background: { 'background-color': '#1d2129' },
  water: { 'fill-color': '#0d3556' },
  waterway: { 'line-color': '#1a4c78' },
  landcover_ice_shelf: { 'fill-color': '#262b33' },
  landcover_glacier: { 'fill-color': '#262b33' },
  landuse_residential: { 'fill-color': '#232831' },
  landcover_wood: { 'fill-color': '#1d2e25' },
  landuse_park: { 'fill-color': '#1f3328' },
  building: { 'fill-color': '#2c323c', 'fill-outline-color': '#3a414d' },
  highway_path: { 'line-color': '#3a414c' },
  highway_minor: { 'line-color': '#3b424e' },
  highway_major_casing: { 'line-color': '#2a2f38' },
  highway_major_inner: { 'line-color': '#545d6c' },
  highway_major_subtle: { 'line-color': '#4a5260' },
  highway_motorway_casing: { 'line-color': '#2a2f38' },
  highway_motorway_inner: { 'line-color': '#7a6a4a' },
  highway_motorway_subtle: { 'line-color': '#6b5d42' },
  railway: { 'line-color': '#444b57' },
  railway_minor: { 'line-color': '#3d434e' },
  railway_transit: { 'line-color': '#3d434e' },
  boundary_state: { 'line-color': '#5a6170' },
  'boundary_country_z0-4': { 'line-color': '#7a8292' },
  'boundary_country_z5-': { 'line-color': '#7a8292' },
  water_name: { 'text-color': '#8fbbe3', 'text-halo-color': '#0d3556' },
  highway_name_other: { 'text-color': '#aab1bc', 'text-halo-color': '#1d2129' },
  highway_name_motorway: { 'text-color': '#c9b48a' },
};

/** Makes the OpenFreeMap dark style readable: clear water, parks and roads, light place labels. Changes the style. */
export function nightStyle(style: StyleSpecification): StyleSpecification {
  for (const layer of style.layers) {
    const l = layer as { id: string; paint?: Record<string, unknown> };
    const paint = (l.paint ??= {});
    Object.assign(paint, NIGHT[l.id] ?? {});
    if (l.id.startsWith('place_')) {
      Object.assign(paint, {
        'text-color': l.id.includes('country') ? '#eef1f5' : '#dde1e8',
        'text-halo-color': 'rgba(10,12,16,0.9)',
        'text-halo-width': 1.4,
      });
    }
  }
  return style;
}
