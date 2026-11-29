/** WGSL of the galaxy. Positions are in the pixels of the scene; premultiplied colours. */

/** A slot of the face atlas on each side: 100 faces. */
export const ATLAS_SIDE = 10;
export const UNIFORM_FLOATS = 4;
/** Pieces of the strip of one line. */
export const SEGMENTS = 24;

/** The colours of the groups, from the palettes of the app: aurora, violet, green, blue, grape, teal, indigo, cyan. */
export const GROUP_COLOURS = ['#3FC6CF', '#9775FA', '#69DB7C', '#4DABF7', '#DA77F2', '#38D9A9', '#748FFC', '#3BC9DB'] as const;
/** A lone star. */
const LONE_COLOUR = '#ADB5BD';

/** The attributes of one instance of each kind, in the order of the lists of a `Scene`. */
export const INSTANCES = {
  stars: ['float32x3'],
  clouds: ['float32x4', 'float32'],
  links: ['float32x4', 'float32x4', 'float32x4'],
  faces: ['float32x4', 'float32x4'],
} as const;

const vec = (hex: string) =>
  `vec3f(${[1, 3, 5].map((at) => (parseInt(hex.slice(at, at + 2), 16) / 255).toFixed(4)).join(', ')})`;

export const SHADER = /* wgsl */ `
struct Uniforms {
  view: vec2f,
  seconds: f32,
  pixel: f32,
}

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var atlas: texture_2d<f32>;
@group(0) @binding(2) var pictures: sampler;

const colours = array<vec3f, ${GROUP_COLOURS.length}>(${GROUP_COLOURS.map(vec).join(', ')});

fn colourOf(index: f32) -> vec3f {
  if (index < 0.0) { return ${vec(LONE_COLOUR)}; }
  return colours[u32(index) % ${GROUP_COLOURS.length}u];
}

fn clip(at: vec2f) -> vec4f {
  return vec4f(at.x / u.view.x * 2.0 - 1.0, 1.0 - at.y / u.view.y * 2.0, 0.0, 1.0);
}

fn corner(vertex: u32) -> vec2f {
  return vec2f(f32(vertex & 1u), f32(vertex >> 1u)) * 2.0 - 1.0;
}

struct Flat {
  @builtin(position) position: vec4f,
  @location(0) at: vec2f,
}

@vertex fn sky(@builtin(vertex_index) vertex: u32) -> Flat {
  let at = corner(vertex);
  return Flat(vec4f(at, 0.0, 1.0), at);
}

@fragment fn skyColour(in: Flat) -> @location(0) vec4f {
  let away = length(vec2f(in.at.x, in.at.y - 0.1) * vec2f(0.8, 0.8));
  let middle = vec3f(0.078, 0.098, 0.169);
  let edge = vec3f(0.027, 0.031, 0.055);
  return vec4f(mix(middle, edge, smoothstep(0.0, 1.0, away)), 1.0);
}

struct Spot {
  @builtin(position) position: vec4f,
  @location(0) at: vec2f,
  @location(1) @interpolate(flat) alpha: f32,
  @location(2) @interpolate(flat) group: f32,
}

@vertex fn star(@builtin(vertex_index) vertex: u32, @location(0) data: vec3f) -> Spot {
  let at = corner(vertex);
  let size = 0.5 + data.z * 1.3;
  return Spot(clip(data.xy + at * size), at, data.z, 0.0);
}

@fragment fn starColour(in: Spot) -> @location(0) vec4f {
  let a = in.alpha * smoothstep(1.0, 0.2, length(in.at));
  return vec4f(vec3f(0.80, 0.84, 1.0) * a, a);
}

@vertex fn cloud(@builtin(vertex_index) vertex: u32, @location(0) data: vec4f, @location(1) group: f32) -> Spot {
  let at = corner(vertex);
  return Spot(clip(data.xy + at * data.z * 1.15), at, data.w, group);
}

@fragment fn cloudColour(in: Spot) -> @location(0) vec4f {
  let near = max(0.0, 1.0 - length(in.at));
  let a = near * near * 0.30 * in.alpha;
  return vec4f(colourOf(in.group) * a, 0.0);
}

struct Line {
  @builtin(position) position: vec4f,
  @location(0) t: f32,
  @location(1) side: f32,
  @location(2) colour: vec3f,
  @location(3) @interpolate(flat) shape: vec4f,
}

@vertex fn line(
  @builtin(vertex_index) vertex: u32,
  @location(0) start: vec4f,
  @location(1) end: vec4f,
  @location(2) extra: vec4f,
) -> Line {
  let t = f32(vertex >> 1u) / ${SEGMENTS}.0;
  let side = f32(vertex & 1u) * 2.0 - 1.0;
  let a = start.xy;
  let c = start.zw;
  let b = end.xy;
  let at = (1.0 - t) * (1.0 - t) * a + 2.0 * (1.0 - t) * t * c + t * t * b;
  var along = 2.0 * (1.0 - t) * (c - a) + 2.0 * t * (b - c);
  if (length(along) < 0.001) { along = vec2f(1.0, 0.0); }
  let across = normalize(vec2f(-along.y, along.x));
  let width = end.z;
  let half = width * 2.5 + 1.5;
  let colour = mix(colourOf(extra.x), colourOf(extra.y), t);
  // width, alpha, place of the light along the line, length of the line.
  var light = -10.0;
  if (extra.w > 0.0) { light = fract(u.seconds * extra.w + extra.z); }
  return Line(clip(at + across * side * half), t, side * half, colour, vec4f(width, end.w, light, length(b - a)));
}

@fragment fn lineColour(in: Line) -> @location(0) vec4f {
  let width = in.shape.x;
  let away = abs(in.side);
  let core = 1.0 - smoothstep(width * 0.5 - 0.7, width * 0.5 + 0.7, away);
  let glow = exp(-away * away / (width * width * 1.6)) * 0.24;
  let a = clamp((core + glow) * in.shape.y, 0.0, 1.0);
  let along = (in.t - in.shape.z) * in.shape.w;
  let size = max(1.3, width * 0.65);
  let spark = exp(-(along * along + away * away) / (size * size)) * min(1.0, in.shape.y * 1.8);
  return vec4f(in.colour * a + vec3f(spark), a);
}

struct Face {
  @builtin(position) position: vec4f,
  @location(0) at: vec2f,
  @location(1) @interpolate(flat) shape: vec4f,
  @location(2) @interpolate(flat) group: f32,
}

@vertex fn face(@builtin(vertex_index) vertex: u32, @location(0) data: vec4f, @location(1) extra: vec4f) -> Face {
  let at = corner(vertex) * 2.0;
  // radius, alpha, picture slot, ring.
  return Face(clip(data.xy + at * data.z), at, vec4f(data.z, data.w, extra.y, extra.z), extra.x);
}

@fragment fn faceColour(in: Face) -> @location(0) vec4f {
  let radius = in.shape.x;
  let away = length(in.at);
  let soft = 1.0 / (radius * u.pixel);
  let slot = max(0.0, in.shape.z);
  let tile = vec2f(slot % ${ATLAS_SIDE}.0, floor(slot / ${ATLAS_SIDE}.0));
  // Inside the tile, so that the next picture does not bleed in.
  let inside = clamp(in.at * 0.5 + 0.5, vec2f(0.02), vec2f(0.98));
  var picture = textureSample(atlas, pictures, (tile + inside) / ${ATLAS_SIDE}.0);
  if (in.shape.z < 0.0) { picture = vec4f(0.0); }
  let colour = colourOf(in.group);
  // A face without a picture is a disc in the colour of its group.
  let body = mix(colour * 0.45, picture.rgb, picture.a);
  let disc = 1.0 - smoothstep(1.0 - soft, 1.0 + soft, away);
  let rim = (1.5 + in.shape.w * 1.5) / radius;
  let ring = smoothstep(1.0 - rim - soft, 1.0 - rim + soft, away) * disc;
  let edge = mix(colour, vec3f(1.0), in.shape.w * 0.75);
  let halo = exp(-(away - 1.0) * (away - 1.0) * 9.0) * (0.38 + in.shape.w * 0.4) * (1.0 - disc);
  let a = (disc + halo) * in.shape.y;
  let rgb = (mix(body, edge, ring) * disc + colour * halo) * in.shape.y;
  return vec4f(rgb, a);
}
`;
