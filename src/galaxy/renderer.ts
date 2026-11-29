/// <reference types="@webgpu/types" />
import { TILE_PX } from '../mosaic/pictures';
import { CLOUD_FLOATS, FACE_FLOATS, LINK_FLOATS, STAR_FLOATS, type Scene } from './scene';
import { ATLAS_SIDE, INSTANCES, SEGMENTS, SHADER, UNIFORM_FLOATS } from './shader';

/** A picture of the galaxy outside the page. `draw` submits at once. */
export interface GalaxySnapshot {
  canvas: OffscreenCanvas;
  draw(scene: Scene): void;
  destroy(): void;
}

export interface GalaxyRenderer {
  resize(width: number, height: number, pixelRatio: number): void;
  /** Copies the picture, so the caller may close the bitmap at once. */
  setFace(slot: number, bitmap: ImageBitmap): void;
  /** Draws at once: call it from an animation frame. */
  draw(scene: Scene): void;
  /** Same faces, on its own square canvas of `size` pixels. */
  snapshot(size: number): GalaxySnapshot;
  destroy(): void;
}

type Kind = keyof typeof INSTANCES;

const MIP_LEVELS = 4;
const MAX_INSTANCES: Record<Kind, number> = { stars: 420, clouds: ATLAS_SIDE * ATLAS_SIDE, links: 600, faces: ATLAS_SIDE * ATLAS_SIDE };
const FLOATS: Record<Kind, number> = { stars: STAR_FLOATS, clouds: CLOUD_FLOATS, links: LINK_FLOATS, faces: FACE_FLOATS };
/** Back to front. */
const ORDER: { kind: Kind; vertex: string; fragment: string; vertices: number; add?: boolean }[] = [
  { kind: 'stars', vertex: 'star', fragment: 'starColour', vertices: 4 },
  { kind: 'clouds', vertex: 'cloud', fragment: 'cloudColour', vertices: 4, add: true },
  { kind: 'links', vertex: 'line', fragment: 'lineColour', vertices: (SEGMENTS + 1) * 2 },
  { kind: 'faces', vertex: 'face', fragment: 'faceColour', vertices: 4 },
];
const SIZES = { float32: 4, float32x2: 8, float32x3: 12, float32x4: 16 };

export async function createGalaxyRenderer(canvas: HTMLCanvasElement, onLost: () => void): Promise<GalaxyRenderer> {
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
  // One layout for every pipeline, so that one set of bindings serves them all.
  const bindingLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility, buffer: {} },
      { binding: 1, visibility, texture: {} },
      { binding: 2, visibility, sampler: {} },
    ],
  });
  const layout = device.createPipelineLayout({ bindGroupLayouts: [bindingLayout] });
  const blend = (add: boolean): GPUBlendState => {
    const part: GPUBlendComponent = { srcFactor: 'one', dstFactor: add ? 'one' : 'one-minus-src-alpha' };
    return { color: part, alpha: part };
  };
  const pipeline = (vertex: string, fragment: string, buffers: GPUVertexBufferLayout[], add: boolean) =>
    device.createRenderPipelineAsync({
      layout,
      vertex: { module, entryPoint: vertex, buffers },
      fragment: { module, entryPoint: fragment, targets: [{ format, blend: blend(add) }] },
      primitive: { topology: 'triangle-strip' },
    });
  const instanceLayout = (kind: Kind): GPUVertexBufferLayout => {
    let offset = 0;
    const attributes = INSTANCES[kind].map((format_, shaderLocation) => {
      const attribute = { shaderLocation, offset, format: format_ };
      offset += SIZES[format_];
      return attribute;
    });
    return { arrayStride: FLOATS[kind] * 4, stepMode: 'instance', attributes };
  };
  const [skyPipeline, ...pipelines] = await Promise.all([
    pipeline('sky', 'skyColour', [], false),
    ...ORDER.map((o) => pipeline(o.vertex, o.fragment, [instanceLayout(o.kind)], o.add ?? false)),
  ]);

  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
  const atlas = device.createTexture({
    size: [ATLAS_SIDE * TILE_PX, ATLAS_SIDE * TILE_PX],
    format: 'rgba8unorm',
    mipLevelCount: MIP_LEVELS,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
  });

  /** The buffers of one picture. All views share the pipelines and the atlas. */
  const createView = () => {
    const uniforms = new Float32Array(UNIFORM_FLOATS);
    const uniformBuffer = device.createBuffer({ size: uniforms.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const buffers = ORDER.map(({ kind }) =>
      device.createBuffer({ size: MAX_INSTANCES[kind] * FLOATS[kind] * 4, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
    );
    const bindings = device.createBindGroup({
      layout: bindingLayout,
      entries: [
        { binding: 0, resource: { buffer: uniformBuffer } },
        { binding: 1, resource: atlas.createView() },
        { binding: 2, resource: sampler },
      ],
    });
    return {
      render(target: GPUCanvasContext, scene: Scene, targetWidth: number) {
        uniforms.set([scene.width, scene.height, scene.seconds, targetWidth / scene.width]);
        device.queue.writeBuffer(uniformBuffer, 0, uniforms);
        const counts = ORDER.map(({ kind }, i) => {
          const data = scene[kind];
          const count = Math.min(MAX_INSTANCES[kind], data.length / FLOATS[kind]);
          if (count > 0) device.queue.writeBuffer(buffers[i], 0, data, 0, count * FLOATS[kind]);
          return count;
        });
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginRenderPass({
          colorAttachments: [
            { view: target.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] },
          ],
        });
        pass.setBindGroup(0, bindings);
        pass.setPipeline(skyPipeline);
        pass.draw(4);
        ORDER.forEach(({ vertices }, i) => {
          if (counts[i] === 0) return;
          pass.setPipeline(pipelines[i]);
          pass.setVertexBuffer(0, buffers[i]);
          pass.draw(vertices, counts[i]);
        });
        pass.end();
        device.queue.submit([encoder.finish()]);
      },
      destroy() {
        for (const buffer of [uniformBuffer, ...buffers]) buffer.destroy();
      },
    };
  };

  const screen = createView();
  let destroyed = false;
  device.lost.then(() => {
    if (!destroyed) onLost();
  });

  return {
    resize(width, height, pixelRatio) {
      if (destroyed) return;
      canvas.width = Math.max(1, Math.round(width * pixelRatio));
      canvas.height = Math.max(1, Math.round(height * pixelRatio));
    },

    setFace(slot, bitmap) {
      if (destroyed || slot < 0 || slot >= ATLAS_SIDE * ATLAS_SIDE) return;
      let source: ImageBitmap | OffscreenCanvas = bitmap;
      for (let level = 0; level < MIP_LEVELS; level++) {
        const size = TILE_PX >> level;
        if (level > 0) {
          const half: OffscreenCanvas = new OffscreenCanvas(size, size);
          half.getContext('2d')!.drawImage(source, 0, 0, size, size);
          source = half;
        }
        const origin = [(slot % ATLAS_SIDE) * size, Math.floor(slot / ATLAS_SIDE) * size];
        device.queue.copyExternalImageToTexture({ source }, { texture: atlas, mipLevel: level, origin }, [size, size]);
      }
    },

    draw(scene) {
      if (!destroyed) screen.render(context, scene, canvas.width);
    },

    snapshot(size) {
      const output = new OffscreenCanvas(size, size);
      const target = output.getContext('webgpu');
      if (destroyed || !target) throw new Error('No WebGPU canvas');
      target.configure({ device, format, alphaMode: 'opaque' });
      const still = createView();
      return {
        canvas: output,
        draw: (scene) => {
          if (!destroyed) still.render(target, scene, size);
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
      screen.destroy();
      atlas.destroy();
      device.destroy();
    },
  };
}
