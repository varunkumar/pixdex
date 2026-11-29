/// <reference types="@webgpu/types" />
import { focusScale, lensCells, type Board } from './board';
import type { MoveKind } from './frames';
import { TILE_PX } from './pictures';
import { ATLAS_SIDE, KIND, SHADER, TILE_FLOATS, UNIFORM_FLOATS } from './shader';
import { NO_SHIMMER, type Shimmer } from './shimmer';

/** One movement of the tiles and the place in it. */
export interface MosaicFrames {
  /** `data` comes from `buildMove`. */
  setMove(data: Float32Array<ArrayBuffer>, kind: MoveKind): void;
  /** Without a shimmer, the tiles have no light. */
  draw(progress: number, shimmer?: Shimmer): void;
}

/** A picture of the mosaic outside the page, at a square size. */
export interface MosaicSnapshot extends MosaicFrames {
  canvas: OffscreenCanvas;
  destroy(): void;
}

export interface MosaicRenderer extends MosaicFrames {
  resize(width: number, height: number, pixelRatio: number, board: Board): void;
  /** Copies the picture, so the caller may close the bitmap at once. */
  setPicture(photo: number, bitmap: ImageBitmap): void;
  setLens(point: { x: number; y: number } | null, focusCell: number | null): void;
  /** Same pictures, its own tiles and no lens. `draw` submits at once, on an opaque dark background. */
  snapshot(size: number): MosaicSnapshot;
  destroy(): void;
}

const TINT = 0.5;
/** Picture sizes in the atlas: 128, 64, 32 and 16 px. */
const MIP_LEVELS = 4;
/** Time for the lens to open or close. */
const LENS_MS = 140;
/** The share of a snapshot around the board. */
const MARGIN = 0.03;
const BACKGROUND = [11 / 255, 13 / 255, 20 / 255, 1];
const CLEAR = [0, 0, 0, 0];
const NO_LENS = { x: 0, y: 0, focus: -1, amount: 0 };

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

  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
  const atlas = device.createTexture({
    size: [ATLAS_SIDE * TILE_PX, ATLAS_SIDE * TILE_PX],
    format: 'rgba8unorm',
    mipLevelCount: MIP_LEVELS,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
  });

  /** The tiles and settings of one picture of the mosaic. All views share the pipeline and the atlas. */
  const createView = () => {
    const uniforms = new Float32Array(UNIFORM_FLOATS);
    const uniformBuffer = device.createBuffer({ size: uniforms.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const tileBuffer = device.createBuffer({
      size: side * side * TILE_FLOATS * 4,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    const bindings = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniformBuffer } },
        { binding: 1, resource: atlas.createView() },
        { binding: 2, resource: sampler },
      ],
    });
    let depth: GPUTexture | null = null;
    let tiles = 0;
    let kind: number = KIND.morph;
    return {
      setSize(width: number, height: number) {
        depth?.destroy();
        depth = device.createTexture({ size: [width, height], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT });
      },
      setMove(data: Float32Array<ArrayBuffer>, move: MoveKind) {
        tiles = data.length / TILE_FLOATS;
        kind = KIND[move];
        device.queue.writeBuffer(tileBuffer, 0, data);
      },
      render(
        target: GPUCanvasContext,
        view: { width: number; height: number },
        board: Board,
        progress: number,
        lens: typeof NO_LENS,
        background: number[],
        shimmer: Shimmer
      ) {
        if (!depth) return;
        uniforms.set([
          view.width, view.height, board.x, board.y, board.size, side, progress, kind,
          lens.x, lens.y, lens.amount, lens.focus, TINT, lensCells(side), focusScale(side),
          shimmer.amount, shimmer.clock, shimmer.sweep, shimmer.heading, shimmer.seed,
          target.canvas.width / view.width, target.canvas.height / view.height,
        ]);
        device.queue.writeBuffer(uniformBuffer, 0, uniforms);
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginRenderPass({
          colorAttachments: [
            { view: target.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: background },
          ],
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
      },
      destroy() {
        for (const resource of [tileBuffer, uniformBuffer, depth]) resource?.destroy();
      },
    };
  };

  const screen = createView();
  let view = { width: 1, height: 1 };
  let board: Board = { x: 0, y: 0, size: side };
  let progress = 1;
  let light = NO_SHIMMER;
  let lens = { ...NO_LENS, target: 0 };
  let frame = 0;
  let last = 0;
  let destroyed = false;

  const paint = (now: number) => {
    frame = 0;
    if (destroyed) return;
    const step = last ? Math.min(1, (now - last) / LENS_MS) : 1;
    lens.amount += Math.sign(lens.target - lens.amount) * Math.min(step, Math.abs(lens.target - lens.amount));
    screen.render(context, view, board, progress, lens, CLEAR, light);
    const moving = lens.amount !== lens.target;
    last = moving ? now : 0;
    if (moving) schedule();
  };

  // Nothing draws while the page is hidden or while nothing changes.
  function schedule() {
    if (!frame && !destroyed && !document.hidden) frame = requestAnimationFrame(paint);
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
      screen.setSize(canvas.width, canvas.height);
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

    setMove(data, kind) {
      if (destroyed) return;
      screen.setMove(data, kind);
      schedule();
    },

    draw(next, shimmer = NO_SHIMMER) {
      if (destroyed) return;
      progress = next;
      light = shimmer;
      schedule();
    },

    setLens(point, focusCell) {
      if (destroyed) return;
      lens = point
        ? { ...lens, x: point.x, y: point.y, focus: focusCell ?? -1, target: 1 }
        : { ...lens, target: 0 };
      schedule();
    },

    snapshot(size) {
      const output = new OffscreenCanvas(size, size);
      const target = output.getContext('webgpu');
      if (destroyed || !target) throw new Error('No WebGPU canvas');
      target.configure({ device, format, alphaMode: 'opaque' });
      const still = createView();
      still.setSize(size, size);
      const square = { width: size, height: size };
      const inside = { x: size * MARGIN, y: size * MARGIN, size: size * (1 - 2 * MARGIN) };
      return {
        canvas: output,
        setMove: (data, kind) => {
          if (!destroyed) still.setMove(data, kind);
        },
        draw: (at, shimmer = NO_SHIMMER) => {
          if (!destroyed) still.render(target, square, inside, at, NO_LENS, BACKGROUND, shimmer);
        },
        destroy: () => {
          still.destroy();
          target.unconfigure();
        },
      };
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', schedule);
      screen.destroy();
      atlas.destroy();
      device.destroy();
    },
  };
}
