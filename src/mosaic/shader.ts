/** Pictures on each side of the square atlas. */
export const ATLAS_SIDE = 20;
/** Floats for each tile: from and to cell (4), from tint (3), to tint (3), from and to photo (2), delay and curve (2). */
export const TILE_FLOATS = 14;
/** Floats of the uniform block, in the order of `Uniforms`. */
export const UNIFORM_FLOATS = 22;
/** The share of a transition that the delays use. */
export const SPREAD = 0.35;
export const KIND = { intro: 0, morph: 1, fade: 2 } as const;
/** The share of tiles that twinkle in each of their turns, and how far a twinkle and the sweep go toward white. */
const TWINKLE_SHARE = 0.12;
const TWINKLE = 0.3;
const SWEEP = 0.22;
/**
 * How many tiles grow in each round of turns, for any grid, and their largest size as a share of the focus tile of the
 * lens. About half of them show at one time.
 */
const ZOOM_TILES = 12;
const ZOOM_OF_FOCUS = 0.75;
/**
 * The share of a cell that stays empty, so every output size looks the same. It is rounded to whole pixels: each row and
 * column then has the same gap. A cell under 9 px has none.
 */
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
  heading: f32,
  seed: f32,
  // Screen pixels for each unit of the view.
  ratio: vec2f,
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
// Rounds an edge to a pixel. It is a little more than a half, so that two tiles round their shared edge the same way.
const EDGE = 0.502;

// A random number from 0 to 1 for a cell, a turn and a use. Whole numbers, so it stays random for any value.
fn chance(cell: vec2f, turn: u32, use_: u32) -> f32 {
  var h = (u32(cell.x) * 73856093u) ^ (u32(cell.y) * 19349663u) ^ (turn * 83492791u);
  h ^= (use_ * 2654435761u) ^ (u32(u.seed) * 374761393u);
  h = h * 747796405u + 2891336453u;
  h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
  return f32(((h >> 22u) ^ h) >> 8u) / 16777215.0;
}

// Each cell takes turns at its own pace. In each turn, chance picks it again, so the pattern never repeats.
// The result goes from 0 to 1 and back once in a chosen turn.
fn turnOf(cell: vec2f, use_: u32, share: f32, shortest: f32) -> f32 {
  let span = shortest * (1.0 + chance(cell, 0u, use_));
  let time = u.clock / span + chance(cell, 0u, use_ + 1u);
  if (chance(cell, u32(time) + 1u, use_ + 2u) > share) { return 0.0; }
  let wave = sin(PI * fract(time));
  return wave * wave * wave * wave;
}

// The light of a still face: some tiles brighten, and one soft band crosses in the direction of the sweep.
fn glintOf(cell: vec2f) -> f32 {
  var band = 0.0;
  if (u.sweep >= 0.0) {
    let way = vec2f(cos(u.heading), sin(u.heading));
    let reach = 0.5 * (abs(way.x) + abs(way.y)) + 0.2;
    let away = dot((cell + 0.5) / u.side - 0.5, way) - mix(-reach, reach, u.sweep);
    band = exp(-away * away / 0.012);
  }
  return u.light * (turnOf(cell, 10u, ${TWINKLE_SHARE}, 1.2) * ${TWINKLE} + band * ${SWEEP});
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

  // Some photos of a still face grow and shrink. The lens takes this away.
  let still = u.light * (1.0 - u.lensAmount);
  var zoom = 0.0;
  if (still > 0.0) { zoom = still * turnOf(end, 20u, ${ZOOM_TILES}.0 / (u.side * u.side), 2.0); }
  scale *= 1.0 + (u.focusScale * ${ZOOM_OF_FOCUS} - 1.0) * zoom;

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
  // The screen draws whole pixels, so the edges of a tile and its gap are whole pixels too.
  let size = cellPx * scale;
  let gap = round(size * u.ratio * ${GAP});
  let low = floor((centre - 0.5 * size) * u.ratio + EDGE);
  let high = max(floor((centre + 0.5 * size) * u.ratio + EDGE) - gap, low + 1.0);
  let point = mix(low, high, corner) / u.ratio;

  var out: Varyings;
  // A larger tile is nearer, so it covers its neighbours.
  let depth = select(0.9 - min(scale, 24.0) / 30.0, 0.01, focused > 0.0);
  out.position = vec4f(point.x / u.view.x * 2.0 - 1.0, 1.0 - point.y / u.view.y * 2.0, depth, 1.0);
  out.uv = corner;
  out.tint = mix(tile.fromTint, tile.toTint, moved);
  out.photos = tile.photos;
  out.blend = moved;
  // A grown tile shows its photo, as under the lens.
  out.tintAmount = u.tintAmount * (1.0 - near) * (1.0 - zoom);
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
