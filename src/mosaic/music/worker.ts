import type { Job } from './composer';
import { renderPart, renderShow } from './synth';

self.onmessage = (event: MessageEvent<{ id: number; job: Job }>) => {
  const { id, job } = event.data;
  const sound = job.kind === 'part' ? renderPart(job.id, job.part) : renderShow(job.id, job.faces, job.holds);
  self.postMessage({ id, sound }, { transfer: [sound.left.buffer, sound.right.buffer] });
};
