#!/usr/bin/env node
import { mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, getBounds, prune } from '@gltf-transform/functions';

const [sourceDir, destinationDir] = process.argv.slice(2);
if (!sourceDir || !destinationDir) throw new Error('Usage: optimize-glbs.mjs <raw-glb-dir> <public-assets-dir>');
await mkdir(destinationDir, { recursive: true });
for (const name of (await readdir(sourceDir)).filter((file) => file.endsWith('.glb')).sort()) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const document = await io.read(path.join(sourceDir, name));
  await document.transform(dedup(), prune());
  if (name !== 'neon-tetra.glb' && !process.argv.includes('--preserve-origin')) {
    // Source clumps are authored in Blender's Z-up coordinates. After export they
    // are Y-up; put their lowest evaluated point precisely on substrate y=0.
    const scene = document.getRoot().getDefaultScene();
    const { min } = getBounds(scene);
    for (const node of scene.listChildren()) {
      const translation = node.getTranslation();
      node.setTranslation([translation[0], translation[1] - min[1], translation[2]]);
    }
  }
  await rm(path.join(destinationDir, name), { force: true });
  await io.write(path.join(destinationDir, name), document);
  console.log(`optimized ${name}`);
}
