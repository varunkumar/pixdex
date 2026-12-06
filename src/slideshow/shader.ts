/** WGSL of the slideshow: a background for each look, and one quad for each sprite. Premultiplied colours. */

/** Pictures that one view holds: those of 3 scenes (`visiblePhotos`). Photo `i` uses layer `i % LAYERS`. */
export const LAYERS = 12;
/** The largest side of a layer. Each picture is stretched to the square, and the shader knows its real shape. */
export const LAYER_PX = 1536;
/** The side of the layers of a view whose picture has this shorter side, in pixels. */
export const layerPx = (shortSide: number): number => (shortSide >= 1440 ? LAYER_PX : 1024);
/** The softness numbers of the layouts count halvings of a picture of this side. */
const SOFT_PX = 400;
export const MIP_LEVELS = 8;
export const UNIFORM_FLOATS = 8;
export const SPRITE_FLOATS = 17;
/** The look numbers of the background shader. */
export const LOOK_NUMBER = { drift: 0, table: 1, river: 2 } as const;

export const SHADER = /* wgsl */ `
struct Uniforms {
  view: vec2f,
  scroll: vec2f,
  seconds: f32,
  pixel: f32,
  look: f32,
  spare: f32,
}

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var pictures: texture_2d_array<f32>;
@group(0) @binding(2) var smoothly: sampler;

const teal = vec3f(0.122, 0.698, 0.741);
const blue = vec3f(0.145, 0.388, 0.922);
const violet = vec3f(0.486, 0.227, 0.929);

fn brand(share: f32) -> vec3f {
  let s = clamp(share, 0.0, 1.0);
  if (s < 0.5) { return mix(teal, blue, s * 2.0); }
  return mix(blue, violet, s * 2.0 - 1.0);
}

struct Full {
  @builtin(position) position: vec4f,
  @location(0) at: vec2f,
}

@vertex fn screen(@builtin(vertex_index) vertex: u32) -> Full {
  let corner = vec2f(f32(vertex & 1u), f32(vertex >> 1u));
  return Full(vec4f(corner.x * 2.0 - 1.0, 1.0 - corner.y * 2.0, 0.0, 1.0), corner * u.view);
}

fn hash(p: vec2f) -> f32 {
  let q = vec2u(vec2i(floor(p)));
  var h = (q.x * 1597334677u) ^ (q.y * 3812015801u);
  h = h * 2654435769u;
  return f32(h >> 8u) / 16777216.0;
}

fn noise(p: vec2f) -> f32 {
  let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  let i = floor(p);
  return mix(
    mix(hash(i), hash(i + vec2f(1.0, 0.0)), s.x),
    mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), s.x),
    s.y,
  );
}

fn glowAt(p: vec2f, middle: vec2f, size: f32) -> f32 {
  let near = max(0.0, 1.0 - length(p - middle) / size);
  return near * near;
}

fn driftSky(p: vec2f) -> vec3f {
  let n = p / u.view;
  let long = max(u.view.x, u.view.y);
  var colour = mix(vec3f(0.043, 0.051, 0.078), vec3f(0.063, 0.102, 0.208), smoothstep(0.0, 0.55, (n.x + n.y) * 0.5));
  colour = mix(colour, vec3f(0.11, 0.059, 0.2), smoothstep(0.55, 1.0, (n.x + n.y) * 0.5));
  let sway = vec2f(sin(u.seconds * 0.17), cos(u.seconds * 0.13)) * 0.06;
  colour += teal * glowAt(p, (vec2f(0.22, 0.28) + sway) * u.view, long * 0.42) * 0.3;
  colour += violet * glowAt(p, (vec2f(0.8, 0.74) - sway) * u.view, long * 0.45) * 0.38;
  for (var k = 0; k < 3; k++) {
    let f = f32(k);
    let y = u.view.y * (0.72 - 0.38 * n.x + 0.1 * sin(n.x * 4.2 + u.seconds * (0.22 + f * 0.05) + f * 0.5) + f * 0.025);
    let away = abs(p.y - y);
    colour += brand(n.x) * (exp(-away * away / 3.0) * 0.28 + exp(-away * away / 900.0) * 0.05) * (1.0 - f * 0.25);
  }
  return colour;
}

fn wood(p: vec2f) -> vec3f {
  let at = p + u.scroll;
  let plank = floor(at.y / 300.0);
  let shift = hash(vec2f(plank, 3.0)) * 900.0;
  let bend = noise(vec2f((at.x + shift) * 0.0025, at.y * 0.012)) * 5.0;
  let grain = noise(vec2f((at.x + shift) * 0.004, at.y * 0.09 + bend));
  let fine = noise(vec2f((at.x + shift) * 0.02, at.y * 0.5 + bend * 2.0));
  var colour = mix(vec3f(0.16, 0.095, 0.058), vec3f(0.36, 0.235, 0.155), grain * 0.8 + fine * 0.2);
  colour *= 0.88 + hash(vec2f(plank, 7.0)) * 0.24;
  // A dark seam between two planks.
  colour *= 0.55 + 0.45 * smoothstep(0.0, 5.0, min(fract(at.y / 300.0), 1.0 - fract(at.y / 300.0)) * 300.0);
  let n = p / u.view;
  colour *= 1.15 - 0.75 * smoothstep(0.1, 0.85, length(n - vec2f(0.45, 0.4)));
  colour += vec3f(1.0, 0.72, 0.42) * glowAt(p, u.view * vec2f(0.15, 0.1), max(u.view.x, u.view.y) * 0.55) * 0.16;
  return colour;
}

@fragment fn background(in: Full) -> @location(0) vec4f {
  if (u.look < 0.5) { return vec4f(driftSky(in.at), 1.0); }
  if (u.look < 1.5) { return vec4f(wood(in.at), 1.0); }
  let n = in.at / u.view;
  return vec4f(mix(vec3f(0.027, 0.035, 0.059), vec3f(0.07, 0.05, 0.13), n.y), 1.0);
}

// The ribbon of the river, over its soft picture. The river layout has the same formula.
@fragment fn ribbonColour(in: Full) -> @location(0) vec4f {
  let upright = u.view.y > u.view.x;
  let at = in.at + u.scroll;
  let along = select(at.x, at.y, upright);
  let across = select(u.view.y, u.view.x, upright);
  let c = select(in.at.y, in.at.x, upright);
  let line = across * (0.5 + sin(along / 610.0) * 0.075 + sin(along / 263.0 + 1.7) * 0.03);
  let away = abs(c - line);
  let a = clamp(
    exp(-away * away / 4200.0) * 0.16 + exp(-away * away / 420.0) * 0.3 + (1.0 - smoothstep(3.0, 5.0, away)) * 0.95,
    0.0, 1.0,
  );
  let share = select(in.at.x / u.view.x, in.at.y / u.view.y, upright);
  return vec4f(brand(share) * a, a);
}

struct Shape {
  @builtin(position) position: vec4f,
  @location(0) local: vec2f,
  @location(1) @interpolate(flat) size: vec4f,
  @location(2) @interpolate(flat) look: vec4f,
  @location(3) @interpolate(flat) tint: vec4f,
  @location(4) @interpolate(flat) extra: vec2f,
}

@vertex fn sprite(
  @builtin(vertex_index) vertex: u32,
  @location(0) place: vec4f,
  @location(1) turn: vec4f,
  @location(2) effect: vec4f,
  @location(3) tint: vec4f,
  @location(4) aspect: f32,
) -> Shape {
  let corner = vec2f(f32(vertex & 1u), f32(vertex >> 1u)) * 2.0 - 1.0;
  let half = place.zw * 0.5;
  // Room around the shape for its glow and shadow.
  let pad = max(effect.y, effect.z * 1.5) + 2.0;
  let local = corner * (half + vec2f(pad));
  let c = cos(turn.x);
  let s = sin(turn.x);
  let at = place.xy + vec2f(local.x * c - local.y * s, local.x * s + local.y * c);
  return Shape(
    vec4f(at.x / u.view.x * 2.0 - 1.0, 1.0 - at.y / u.view.y * 2.0, 0.0, 1.0),
    local,
    vec4f(half, turn.y, turn.z),
    vec4f(turn.w, effect.x, effect.y, effect.z),
    tint,
    vec2f(effect.w, aspect),
  );
}

fn boxAway(p: vec2f, half: vec2f, radius: f32) -> f32 {
  let q = abs(p) - half + vec2f(radius);
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - radius;
}

// The picture of a photo sprite at a point, cut to cover its card. "soft" is a number of picture halvings.
fn picture(p: vec2f, half: vec2f, layer: i32, aspect: f32, soft: f32) -> vec3f {
  let card = half.x / half.y;
  var cut = vec2f(1.0, 1.0);
  if (aspect > card) { cut.x = card / aspect; } else { cut.y = aspect / card; }
  let uv = clamp(vec2f(0.5) + p / (half * 2.0) * cut, vec2f(0.002), vec2f(0.998));
  // The mip that matches the size on screen, then the asked softness.
  let shown = max(half.x / cut.x, half.y / cut.y) * 2.0 * u.pixel;
  let side = f32(textureDimensions(pictures).x);
  let sharp = max(0.0, log2(side / max(1.0, shown)));
  // A soft picture looks the same with every layer size.
  let blurred = select(0.0, soft + log2(side / ${SOFT_PX}.0), soft >= 0.05);
  let level = min(${MIP_LEVELS - 1}.0, max(sharp, blurred));
  var sum = textureSampleLevel(pictures, smoothly, uv, layer, level).rgb;
  if (soft < 0.05) { return sum; }
  let ringSize = exp2(soft) / ${SOFT_PX}.0 * 0.75;
  sum *= 2.0;
  for (var k = 0; k < 8; k++) {
    let angle = f32(k) * 0.7854;
    let far = ringSize * select(1.0, 1.9, k % 2 == 1);
    sum += textureSampleLevel(pictures, smoothly, uv + vec2f(cos(angle), sin(angle)) * far, layer, level).rgb;
  }
  return sum / 10.0;
}

@fragment fn spriteColour(in: Shape) -> @location(0) vec4f {
  let half = in.size.xy;
  let radius = min(in.size.z, min(half.x, half.y));
  let border = in.size.w;
  let alpha = in.look.x;
  let soft = in.look.y;
  let glow = in.look.z;
  let shadow = in.look.w;
  let kind = i32(in.extra.x + 0.5);
  if (kind == 2) {
    let r = length(in.local / half);
    let a = max(0.0, exp(-r * r * 3.5) - 0.03) * alpha;
    // No coverage: the light adds to what is below.
    return vec4f(in.tint.rgb * a, 0.0);
  }
  let away = boxAway(in.local, half, radius);
  // A soft picture has a soft edge too.
  var edge = 1.0 / u.pixel;
  if (soft >= 2.5) { edge = half.x * 0.25; }
  let inside = clamp(0.5 - away / edge, 0.0, 1.0);
  var colour = in.tint.rgb;
  if (kind == 0) {
    // A glowing card has a border in the brand colours.
    var rim = in.tint.rgb;
    if (glow > 20.0) { rim = mix(rim, brand(in.local.x / half.x * 0.5 + 0.5), min(1.0, glow / 60.0)); }
    let inner = half - vec2f(border);
    let within = clamp(0.5 - boxAway(in.local, inner, max(0.0, radius - border)) * u.pixel, 0.0, 1.0);
    let seen = picture(in.local, inner, i32(in.tint.w), in.extra.y, soft);
    colour = select(seen, mix(rim, seen, within), border > 0.0);
  }
  var under = vec4f(0.0);
  if (shadow > 0.0) {
    let dropped = boxAway(in.local - vec2f(0.0, shadow * 0.35), half, radius);
    under = vec4f(0.0, 0.0, 0.0, 0.55 * (1.0 - smoothstep(-shadow * 0.2, shadow, dropped)));
  }
  if (glow > 0.0) {
    let far = max(0.0, away) / glow;
    let light = exp(-far * far * 5.0) * 0.6 * min(1.0, glow / 40.0);
    under = under * (1.0 - light * 0.5) + vec4f(brand(in.local.x / half.x * 0.35 + 0.5) * light, light * 0.5);
  }
  let top = vec4f(colour, 1.0) * inside;
  return (top + under * (1.0 - inside)) * alpha;
}
`;
