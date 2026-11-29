/** Pictures on each side of the square atlas. */
export const ATLAS_SIDE = 20;
/** Floats for each tile: from and to cell (4), from tint (3), to tint (3), from and to photo (2), delay and curve (2). */
export const TILE_FLOATS = 14;
/** Floats of the uniform block, in the order of `Uniforms`. */
export const UNIFORM_FLOATS = 18;
/** The share of a transition that the delays use. */
export const SPREAD = 0.35;
export const KIND = { intro: 0, morph: 1, fade: 2 } as const;
/** The share of tiles that twinkle, and how far a twinkle and the sweep go toward white. */
const TWINKLE_SHARE = 0.12;
const TWINKLE = 0.3;
const SWEEP = 0.22;
/** The share of a cell that stays empty, so every output size looks the same. */
const GAP = 0.06;

/**
 * One quad for each tile. The vertex stage computes the motion from the time, so the CPU does no work in a frame.
 * An atlas cell without a picture is transparent, so its tile shows the portrait colour.
 */
export const SHADER = /* wgsl */ `
struct Uniforms {
  view: vec2f,
  origin: vec2f,
  boardSize: f32,
  side: f32,
  time: f32,
  kind: f32,
  lens: vec2f,
  lensAmount: f32,
  focus: f32,
  tintAmount: f32,
  lensCells: f32,
  focusScale: f32,
  light: f32,
  clock: f32,
  sweep: f32,
}

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var atlas: texture_2d<f32>;
@group(0) @binding(2) var pictures: sampler;

struct Tile {
  @location(0) path: vec4f,
  @location(1) fromTint: vec3f,
  @location(2) toTint: vec3f,
  @location(3) photos: vec2f,
  @location(4) motion: vec2f,
}

struct Varyings {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) tint: vec3f,
  @location(2) @interpolate(flat) photos: vec2f,
  @location(3) @interpolate(flat) blend: f32,
  @location(4) @interpolate(flat) tintAmount: f32,
  @location(5) @interpolate(flat) ring: f32,
  @location(6) @interpolate(flat) glint: f32,
}

const PI = 3.14159265;

// A fixed number from 0 to 1 for each cell.
fn chance(cell: vec2f, salt: f32) -> f32 {
  return fract(sin(dot(cell, vec2f(12.9898, 78.233)) + salt) * 43758.5453);
}

// The light of a still face: some tiles brighten, each at its own pace, and one soft band crosses the diagonal.
fn glintOf(cell: vec2f) -> f32 {
  let beat = fract(u.clock / (2.5 + 2.5 * chance(cell, 1.0)) + chance(cell, 2.0));
  let flare = max(0.0, 1.0 - abs(beat - 0.5) * 6.0);
  let twinkle = select(0.0, flare * flare, chance(cell, 3.0) > ${1 - TWINKLE_SHARE});
  var band = 0.0;
  if (u.sweep >= 0.0) {
    let away = (cell.x + cell.y) / (2.0 * u.side) - mix(-0.2, 1.2, u.sweep);
    band = exp(-away * away / 0.006);
  }
  return u.light * (twinkle * ${TWINKLE} + band * ${SWEEP});
}

// No jerk at the start or the end.
fn ease(p: f32) -> f32 {
  return p * p * p * (p * (p * 6.0 - 15.0) + 10.0);
}

@vertex
fn vertex(tile: Tile, @builtin(vertex_index) index: u32) -> Varyings {
  let corner = vec2f(f32(index & 1u), f32(index >> 1u));
  // The intro and the fade wait for their delay. A morph tile changes between its start and 1 minus its start.
  var progress = clamp((u.time - tile.motion.x * ${SPREAD}) / ${1 - SPREAD}, 0.0, 1.0);
  if (u.kind == ${KIND.morph}.0) {
    progress = clamp((u.time - tile.motion.x) / (1.0 - 2.0 * tile.motion.x), 0.0, 1.0);
  }
  let moved = ease(progress);
  let start = tile.path.xy;
  let end = tile.path.zw;
  var cell = end;
  var scale = 1.0;
  if (u.kind == ${KIND.intro}.0) {
    let way = end - start;
    cell = mix(start, end, moved) + vec2f(-way.y, way.x) * tile.motion.y * sin(PI * moved);
    scale = 1.0 + (1.0 - moved) * 2.5;
  }

  let cellPx = u.boardSize / u.side;
  var centre = u.origin + (cell + 0.5) * cellPx;
  var near = u.lensAmount * max(0.0, 1.0 - distance(centre, u.lens) / (u.lensCells * cellPx));
  scale *= 1.0 + 4.0 * near * near;
  // The lens pushes the tiles apart, so the neighbours show around the focus tile.
  centre += (centre - u.lens) * near * 1.1;
  var focused = 0.0;
  if (u.lensAmount > 0.0 && end.y * u.side + end.x == u.focus) {
    focused = u.lensAmount;
    scale = mix(scale, u.focusScale, u.lensAmount);
    centre = u.origin + (cell + 0.5) * cellPx;
    near = max(near, u.lensAmount);
  }
  let size = max(cellPx * scale * ${1 - GAP}, 0.5);
  let point = centre + (corner - 0.5) * size;

  var out: Varyings;
  // A larger tile is nearer, so it covers its neighbours.
  let depth = select(0.9 - min(scale, 8.0) / 10.0, 0.01, focused > 0.0);
  out.position = vec4f(point.x / u.view.x * 2.0 - 1.0, 1.0 - point.y / u.view.y * 2.0, depth, 1.0);
  out.uv = corner;
  out.tint = mix(tile.fromTint, tile.toTint, moved);
  out.photos = tile.photos;
  out.blend = moved;
  out.tintAmount = u.tintAmount * (1.0 - near);
  out.ring = select(0.0, 1.5 / size, focused > 0.5);
  // The lens takes the light away.
  out.glint = glintOf(end) * (1.0 - u.lensAmount);
  return out;
}

fn picture(photo: f32, uv: vec2f) -> vec4f {
  // Half a texel of the smallest level keeps the neighbour pictures out.
  let inside = clamp(uv, vec2f(0.5 / 16.0), vec2f(1.0 - 0.5 / 16.0));
  let place = vec2f(photo % ${ATLAS_SIDE}.0, floor(photo / ${ATLAS_SIDE}.0));
  return textureSample(atlas, pictures, (place + inside) / ${ATLAS_SIDE}.0);
}

@fragment
fn fragment(in: Varyings) -> @location(0) vec4f {
  let first = picture(in.photos.x, in.uv);
  let second = picture(in.photos.y, in.uv);
  let shown = mix(mix(in.tint, first.rgb, first.a), mix(in.tint, second.rgb, second.a), in.blend);
  var colour = mix(shown, in.tint, in.tintAmount);
  let edge = min(min(in.uv.x, in.uv.y), min(1.0 - in.uv.x, 1.0 - in.uv.y));
  colour += (vec3f(1.0) - colour) * in.glint;
  if (edge < in.ring) { colour = vec3f(1.0); }
  return vec4f(colour, 1.0);
}
`;
