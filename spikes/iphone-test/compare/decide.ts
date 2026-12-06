// THROWAWAY: applies the Mac species policy to raw detections. No subjects, so no animal-cue guard.
import { readFileSync } from 'node:fs';
import { decideSpecies } from '../../../agent/src/species/decide';

const input = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const names = (d: Parameters<typeof decideSpecies>[0]) => decideSpecies(d).map((s) => s.scientific).sort();
console.log(JSON.stringify(Object.fromEntries(Object.entries(input).map(([k, d]) => [k, names(d as never)]))));
