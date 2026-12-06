// THROWAWAY: applies the Mac species policy to the phone report, with the Apple subjects as the animal-cue guard.
import { readFileSync } from 'node:fs';
import { decideSpecies } from '../../../agent/src/species/decide';

const report = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const out: Record<string, unknown> = {};
for (const p of report.photos) {
  if (!p.species) continue;
  const show = (s: { common: string; scientific: string; score: number; box?: unknown }) =>
    `${s.common} (${s.scientific}) ${s.score}${s.box ? ' [box]' : ''}`;
  out[p.speciesFile] = {
    guarded: decideSpecies(p.species, { subjects: p.apple?.analysis.subjects }).map(show),
    unguarded: decideSpecies(p.species).map(show),
  };
}
console.log(JSON.stringify(out));
