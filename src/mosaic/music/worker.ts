import type { Job } from './composer';
import { renderPart, renderShow, renderSpans } from './synth';

self.onmessage = (event: MessageEvent<{ id: number; job: Job }>) => {
  const { id, job } = event.data;
  const sound =
    job.kind === 'part'
      ? renderPart(job.id, job.part)
      : job.kind === 'show'
        ? renderShow(job.id, job.faces, job.holds)
        : renderSpans(job.id, job.spans, job.totalMs);
  self.postMessage({ id, sound }, { transfer: [sound.left.buffer, sound.right.buffer] });
};
