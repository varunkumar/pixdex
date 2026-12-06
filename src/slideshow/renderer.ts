/// <reference types="@webgpu/types" />
import type { Frame, Look } from './layout/types';
import { packSprites } from './pack';
import { layerPx, LAYERS, LOOK_NUMBER, MIP_LEVELS, SHADER, SPRITE_FLOATS, UNIFORM_FLOATS } from './shader';

/** One picture surface with its own photos: the screen, or a picture or video outside the page. */
export interface SlideshowView {
  /** The side of the pictures that this view holds. */
  layer: number;
  /** Copies the picture, so the caller may close the bitmap at once. `aspect` is the real width by height. */
  setPhoto(photo: number, bitmap: ImageBitmap, aspect: number, sharp: boolean): void;
  /** With `sharp`: its original is there. */
  has(photo: number, sharp?: boolean): boolean;
  /** Draws at once: call it from an animation frame, or outside the page. */
  draw(frame: Frame, look: Look): void;
}

export interface SlideshowSnapshot extends SlideshowView {
  canvas: OffscreenCanvas;
  destroy(): void;
}

export interface SlideshowRenderer extends SlideshowView {
  resize(width: number, height: number, pixelRatio: number): void;
  /** Forgets the photos: another pick of photos starts. */
  clear(): void;
  snapshot(width: number, height: number): SlideshowSnapshot;
  destroy(): void;
}

const MAX_SPRITES = 800;
/** The longest side of the screen canvas, in pixels. */
const MAX_CANVAS = 3840;
const ATTRIBUTES: GPUVertexFormat[] = ['float32x4', 'float32x4', 'float32x4', 'float32x4', 'float32'];

export async function createSlideshowRenderer(canvas: HTMLCanvasElement, onLost: () => void): Promise<SlideshowRenderer> {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw new Error('No WebGPU adapter');
  const device = await adapter.requestDevice();
  const context = canvas.getContext('webgpu');
  if (!context) {
    device.destroy();
    throw new Error('No WebGPU canvas');
  }
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  const module = device.createShaderModule({ code: SHADER });
  const visibility = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
  const bindingLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility, buffer: {} },
      { binding: 1, visibility, texture: { viewDimension: '2d-array' } },
      { binding: 2, visibility, sampler: {} },
    ],
  });
  const layout = device.createPipelineLayout({ bindGroupLayouts: [bindingLayout] });
  const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
  const pipeline = (vertex: string, fragment: string, buffers: GPUVertexBufferLayout[]) =>
    device.createRenderPipelineAsync({
      layout,
      vertex: { module, entryPoint: vertex, buffers },
      fragment: { module, entryPoint: fragment, targets: [{ format, blend: { color: over, alpha: over } }] },
      primitive: { topology: 'triangle-strip' },
    });
  let offset = 0;
  const attributes = ATTRIBUTES.map((kind, shaderLocation) => {
    const attribute = { shaderLocation, offset, format: kind };
    offset += kind === 'float32' ? 4 : 16;
    return attribute;
  });
  const [background, ribbon, sprites] = await Promise.all([
    pipeline('screen', 'background', []),
    pipeline('screen', 'ribbonColour', []),
    pipeline('sprite', 'spriteColour', [{ arrayStride: SPRITE_FLOATS * 4, stepMode: 'instance', attributes }]),
  ]);
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });

  /** The pictures and buffers of one view. All views share the pipelines. */
  const createView = (side: number) => {
    const pictures = device.createTexture({
      size: [side, side, LAYERS],
      format: 'rgba8unorm',
      mipLevelCount: MIP_LEVELS,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    const uniforms = new Float32Array(UNIFORM_FLOATS);
    const uniformBuffer = device.createBuffer({ size: uniforms.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const data = new Float32Array(MAX_SPRITES * SPRITE_FLOATS);
    const instances = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    const bindings = device.createBindGroup({
      layout: bindingLayout,
      entries: [
        { binding: 0, resource: { buffer: uniformBuffer } },
        { binding: 1, resource: pictures.createView({ dimension: '2d-array' }) },
        { binding: 2, resource: sampler },
      ],
    });
    /** The photo in each layer, and its shape. */
    const held = new Array<{ photo: number; aspect: number; sharp: boolean } | undefined>(LAYERS);
    const find = (photo: number) => {
      const layer = photo % LAYERS;
      const there = held[layer];
      return there?.photo === photo ? { layer, aspect: there.aspect, sharp: there.sharp } : null;
    };
    return {
      layer: side,
      setPhoto(photo: number, bitmap: ImageBitmap, aspect: number, sharp: boolean) {
        const layer = photo % LAYERS;
        let source: ImageBitmap | OffscreenCanvas = bitmap;
        for (let level = 0; level < MIP_LEVELS; level++) {
          const size = side >> level;
          if (level > 0 || bitmap.width !== side || bitmap.height !== side) {
            const smaller: OffscreenCanvas = new OffscreenCanvas(size, size);
            smaller.getContext('2d')!.drawImage(source, 0, 0, size, size);
            source = smaller;
          }
          device.queue.copyExternalImageToTexture(
            { source },
            { texture: pictures, mipLevel: level, origin: [0, 0, layer] },
            [size, size]
          );
        }
        held[layer] = { photo, aspect, sharp };
      },
      has(photo: number, sharp = false) {
        const there = find(photo);
        return there !== null && (!sharp || there.sharp);
      },
      clear: () => void held.fill(undefined),
      render(target: GPUCanvasContext, targetWidth: number, frame: Frame, look: Look) {
        uniforms.set([
          frame.width, frame.height, frame.scroll[0], frame.scroll[1],
          frame.seconds, targetWidth / frame.width, LOOK_NUMBER[look], 0,
        ]);
        device.queue.writeBuffer(uniformBuffer, 0, uniforms);
        const { count, behind } = packSprites(frame, find, data, MAX_SPRITES);
        if (count > 0) device.queue.writeBuffer(instances, 0, data, 0, count * SPRITE_FLOATS);
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginRenderPass({
          colorAttachments: [
            { view: target.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] },
          ],
        });
        pass.setBindGroup(0, bindings);
        pass.setPipeline(background);
        pass.draw(4);
        const shapes = (first: number, many: number) => {
          if (many <= 0) return;
          pass.setPipeline(sprites);
          pass.setVertexBuffer(0, instances);
          pass.draw(4, many, 0, first);
        };
        const under = look === 'river' ? behind : 0;
        shapes(0, under);
        if (look === 'river') {
          pass.setPipeline(ribbon);
          pass.draw(4);
        }
        shapes(under, count - under);
        pass.end();
        device.queue.submit([encoder.finish()]);
      },
      destroy() {
        pictures.destroy();
        uniformBuffer.destroy();
        instances.destroy();
      },
    };
  };

  const dense = Math.min(window.devicePixelRatio || 1, 2);
  const screen = createView(layerPx(Math.min(window.screen.width, window.screen.height) * dense));
  let destroyed = false;
  device.lost.then(() => {
    if (!destroyed) onLost();
  });

  return {
    resize(width, height, pixelRatio) {
      if (destroyed) return;
      const ratio = Math.min(pixelRatio, MAX_CANVAS / Math.max(1, width, height));
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
    },
    layer: screen.layer,
    setPhoto(photo, bitmap, aspect, sharp) {
      if (!destroyed) screen.setPhoto(photo, bitmap, aspect, sharp);
    },
    has: (photo, sharp) => screen.has(photo, sharp),
    clear: () => screen.clear(),
    draw(frame, look) {
      if (!destroyed) screen.render(context, canvas.width, frame, look);
    },
    snapshot(width, height) {
      const output = new OffscreenCanvas(width, height);
      const target = output.getContext('webgpu');
      if (destroyed || !target) throw new Error('No WebGPU canvas');
      target.configure({ device, format, alphaMode: 'opaque' });
      const own = createView(layerPx(Math.min(width, height)));
      return {
        canvas: output,
        layer: own.layer,
        setPhoto: (photo, bitmap, aspect, sharp) => {
          if (!destroyed) own.setPhoto(photo, bitmap, aspect, sharp);
        },
        has: own.has,
        draw: (frame, look) => {
          if (!destroyed) own.render(target, width, frame, look);
        },
        destroy: () => {
          own.destroy();
          target.unconfigure();
        },
      };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      screen.destroy();
      device.destroy();
    },
  };
}
