/// <reference types="@webgpu/types" />
import type { Board } from './board';
import type { Rgb, TileInstance } from './layout';
import { TILE_PX } from './pictures';
import { ATLAS_SIDE, KIND, SHADER, SPREAD, TILE_FLOATS, UNIFORM_FLOATS } from './shader';

/**
 * `intro` flies in from outside the view, `morph` moves from the layout on screen, `fade` cross-fades in place,
 * `keep` changes the targets and lets a running transition go on, and `none` jumps.
 */
export type Transition = { kind: 'intro' | 'morph' | 'fade' | 'keep' | 'none'; ms: number };

export interface MosaicRenderer {
  resize(width: number, height: number, pixelRatio: number, board: Board): void;
  /** Copies the picture, so the caller may close the bitmap at once. */
  setPicture(photo: number, bitmap: ImageBitmap): void;
  setLayout(tiles: TileInstance[], transition: Transition): void;
  setLens(point: { x: number; y: number } | null, focusCell: number | null): void;
  clearPictures(): void;
  destroy(): void;
}

export const hasWebGpu = (): boolean => 'gpu' in navigator;

const TINT = 0.5;
/** Picture sizes in the atlas: 128, 64, 32 and 16 px. */
const MIP_LEVELS = 4;
/** Time for the lens to open or close. */
const LENS_MS = 140;

interface Shown {
  x: number;
  y: number;
  tint: Rgb;
  photo: number;
}

/** A fixed number from 0 to 1 for each tile. */
const noise = (index: number, salt: number) => {
  const v = Math.sin((index + 1) * 12.9898 + salt * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

const ease = (p: number) => (p < 0.5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2);

export async function createRenderer(canvas: HTMLCanvasElement, side: number, onLost: () => void): Promise<MosaicRenderer> {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw new Error('No WebGPU adapter');
  const device = await adapter.requestDevice();
  const context = canvas.getContext('webgpu');
  if (!context) {
    device.destroy();
    throw new Error('No WebGPU canvas');
  }
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'premultiplied' });

  const module = device.createShaderModule({ code: SHADER });
  const pipeline = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: {
      module,
      entryPoint: 'vertex',
      buffers: [
        {
          arrayStride: TILE_FLOATS * 4,
          stepMode: 'instance',
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x4' },
            { shaderLocation: 1, offset: 16, format: 'float32x3' },
            { shaderLocation: 2, offset: 28, format: 'float32x3' },
            { shaderLocation: 3, offset: 40, format: 'float32x2' },
            { shaderLocation: 4, offset: 48, format: 'float32x2' },
          ],
        },
      ],
    },
    fragment: { module, entryPoint: 'fragment', targets: [{ format }] },
    primitive: { topology: 'triangle-strip' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less-equal' },
  });

  const uniforms = new Float32Array(UNIFORM_FLOATS);
  const uniformBuffer = device.createBuffer({ size: uniforms.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const tileData = new Float32Array(side * side * TILE_FLOATS);
  const tileBuffer = device.createBuffer({ size: tileData.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });

  let atlas: GPUTexture;
  let bindings: GPUBindGroup;
  const createAtlas = () => {
    atlas = device.createTexture({
      size: [ATLAS_SIDE * TILE_PX, ATLAS_SIDE * TILE_PX],
      format: 'rgba8unorm',
      mipLevelCount: MIP_LEVELS,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    bindings = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniformBuffer } },
        { binding: 1, resource: atlas.createView() },
        { binding: 2, resource: sampler },
      ],
    });
  };
  createAtlas();

  let depth: GPUTexture | null = null;
  let view = { width: 1, height: 1 };
  let board: Board = { x: 0, y: 0, size: side };
  let shown: Shown[] = [];
  let tiles = 0;
  let run = { kind: KIND.morph as number, start: 0, ms: 0 };
  let lens = { x: 0, y: 0, focus: -1, amount: 0, target: 0 };
  let frame = 0;
  let last = 0;
  let destroyed = false;

  const time = (now: number) => (run.ms > 0 ? Math.min(1, (now - run.start) / run.ms) : 1);

  const draw = (now: number) => {
    frame = 0;
    if (destroyed || !depth) return;
    const step = last ? Math.min(1, (now - last) / LENS_MS) : 1;
    lens.amount += Math.sign(lens.target - lens.amount) * Math.min(step, Math.abs(lens.target - lens.amount));
    const t = time(now);
    uniforms.set([
      view.width, view.height, board.x, board.y, board.size, side, t, run.kind,
      lens.x, lens.y, lens.amount, lens.focus, TINT,
    ]);
    device.queue.writeBuffer(uniformBuffer, 0, uniforms);
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }],
      depthStencilAttachment: { view: depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    if (tiles > 0) {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindings);
      pass.setVertexBuffer(0, tileBuffer);
      pass.draw(4, tiles);
    }
    pass.end();
    device.queue.submit([encoder.finish()]);
    const moving = t < 1 || lens.amount !== lens.target;
    last = moving ? now : 0;
    if (moving) schedule();
  };

  // Nothing draws while the page is hidden or while nothing changes.
  function schedule() {
    if (!frame && !destroyed && !document.hidden) frame = requestAnimationFrame(draw);
  }
  document.addEventListener('visibilitychange', schedule);

  device.lost.then(() => {
    if (!destroyed) onLost();
  });

  return {
    resize(width, height, pixelRatio, next) {
      if (destroyed) return;
      view = { width, height };
      board = next;
      canvas.width = Math.max(1, Math.round(width * pixelRatio));
      canvas.height = Math.max(1, Math.round(height * pixelRatio));
      depth?.destroy();
      depth = device.createTexture({ size: [canvas.width, canvas.height], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT });
      schedule();
    },

    setPicture(photo, bitmap) {
      if (destroyed || photo >= ATLAS_SIDE * ATLAS_SIDE) return;
      let source: ImageBitmap | OffscreenCanvas = bitmap;
      for (let level = 0; level < MIP_LEVELS; level++) {
        const size = TILE_PX >> level;
        if (level > 0) {
          const half: OffscreenCanvas = new OffscreenCanvas(size, size);
          half.getContext('2d')!.drawImage(source, 0, 0, size, size);
          source = half;
        }
        const origin = [(photo % ATLAS_SIDE) * size, Math.floor(photo / ATLAS_SIDE) * size];
        device.queue.copyExternalImageToTexture({ source }, { texture: atlas, mipLevel: level, origin }, [size, size]);
      }
      schedule();
    },

    setLayout(next, transition) {
      if (destroyed) return;
      const now = performance.now();
      const cellPx = board.size / side;
      const outside = Math.hypot(view.width, view.height) / 2 / cellPx;
      const keep = transition.kind === 'keep' && time(now) < 1;
      const before = new Map(shown.map((s) => [s.y * side + s.x, s]));
      const t = time(now);
      next.forEach((tile, i) => {
        const at = i * TILE_FLOATS;
        const x = tile.cell % side;
        const y = Math.floor(tile.cell / side);
        const old = shown[i] ?? { x, y, tint: tile.tint, photo: tile.photo };
        let from = { x, y, tint: tile.tint, photo: tile.photo };
        if (keep) {
          from = { x: tileData[at], y: tileData[at + 1], tint: [tileData[at + 4] * 255, tileData[at + 5] * 255, tileData[at + 6] * 255], photo: tile.photo };
        } else if (transition.kind === 'intro') {
          const angle = noise(i, 1) * Math.PI * 2;
          const radius = outside + side * (0.25 + noise(i, 2));
          from = { ...from, x: side / 2 + Math.cos(angle) * radius, y: side / 2 + Math.sin(angle) * radius };
        } else if (transition.kind === 'morph') {
          // A change during a movement starts from where the tile is now.
          const moved = run.kind === KIND.fade ? 1 : ease(Math.min(1, Math.max(0, (t - tileData[at + 12] * SPREAD) / (1 - SPREAD))));
          const mix = (a: number, b: number) => a + (b - a) * moved;
          const startX = shown[i] ? mix(tileData[at], old.x) : x;
          const startY = shown[i] ? mix(tileData[at + 1], old.y) : y;
          from = { x: startX, y: startY, tint: old.tint, photo: tile.photo };
        } else if (transition.kind === 'fade') {
          from = before.get(tile.cell) ?? from;
        }
        let delay = tileData[at + 12];
        let curve = tileData[at + 13];
        if (!keep) {
          const centre = Math.hypot(x - side / 2, y - side / 2) / side;
          delay = transition.kind === 'intro' ? Math.min(1, noise(i, 3) * 0.6 + centre * 0.55) : transition.kind === 'morph' ? noise(i, 3) * 0.7 : 0;
          curve = transition.kind === 'intro' ? (noise(i, 4) - 0.5) * 0.5 : (noise(i, 4) - 0.5) * 0.7;
        }
        tileData.set(
          [
            from.x, from.y, x, y,
            from.tint[0] / 255, from.tint[1] / 255, from.tint[2] / 255,
            tile.tint[0] / 255, tile.tint[1] / 255, tile.tint[2] / 255,
            from.photo, tile.photo,
            delay, curve,
          ],
          at
        );
      });
      shown = next.map((tile) => ({ x: tile.cell % side, y: Math.floor(tile.cell / side), tint: tile.tint, photo: tile.photo }));
      tiles = next.length;
      if (!keep) {
        const moves = transition.kind === 'intro' || transition.kind === 'morph' || transition.kind === 'fade';
        const kind = transition.kind === 'intro' ? KIND.intro : transition.kind === 'fade' ? KIND.fade : KIND.morph;
        run = { kind, start: now, ms: moves ? transition.ms : 0 };
      }
      device.queue.writeBuffer(tileBuffer, 0, tileData);
      schedule();
    },

    setLens(point, focusCell) {
      if (destroyed) return;
      lens = point
        ? { ...lens, x: point.x, y: point.y, focus: focusCell ?? -1, target: 1 }
        : { ...lens, target: 0 };
      schedule();
    },

    clearPictures() {
      if (destroyed) return;
      atlas.destroy();
      createAtlas();
      schedule();
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', schedule);
      for (const resource of [tileBuffer, uniformBuffer, atlas, depth]) resource?.destroy();
      context.unconfigure();
      device.destroy();
    },
  };
}
