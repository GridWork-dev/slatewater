#!/usr/bin/env node
import { NodeIO } from '@gltf-transform/core';
import { getBounds } from '@gltf-transform/functions';

const [baseline, edited] = process.argv.slice(2);
if (!baseline || !edited) throw new Error('Usage: verify-roundtrip.mjs <baseline.glb> <edited.glb>');
const dimension = async (file) => {
  const document = await new NodeIO().read(file);
  const bounds = getBounds(document.getRoot().getDefaultScene());
  return bounds.max.map((value, index) => value - bounds.min[index]);
};
const before = await dimension(baseline);
const after = await dimension(edited);
if (!after.some((value, index) => value - before[index] > 0.003)) {
  throw new Error(`Fixture edit was not reflected in exported bounds: ${before} -> ${after}`);
}
console.log(JSON.stringify({ baseline: before, edited: after, proof: 'existing .blend edit changed exported GLB bounds' }));
