#!/usr/bin/env node
import { readdir, stat, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';

const directory = process.argv[2] || 'public/assets';
const expected = ['anubias', 'cryptocoryne', 'vallisneria', 'river-stone', 'slate-stone', 'driftwood', 'neon-tetra'];
const manifestIndex = process.argv.indexOf('--manifest');
const manifestPath = manifestIndex >= 0 ? process.argv[manifestIndex + 1] : null;
const metadataDirectory = fileURLToPath(new URL('../../assets-source/metadata/', import.meta.url));

async function readPlacementMetadata(id) {
  let data;
  try { data = JSON.parse(await readFile(path.join(metadataDirectory, `${id}.json`), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
  const vector = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  if (data.version !== 1 || data.assetId !== id || !['solid', 'rooted', 'attached', 'school'].includes(data.placementClass)) throw new Error('invalid placement metadata identity/class');
  if (!vector(data.contactAnchor) || !Number.isFinite(data.burialM) || data.burialM < 0 || data.burialM > 0.05) throw new Error('invalid contact anchor/burial');
  if (!Array.isArray(data.colliders) || data.colliders.length > 32) throw new Error('invalid collision proxy list');
  for (const collider of data.colliders) {
    if (collider.type === 'sphere' && vector(collider.center) && collider.radius > 0 && Number.isFinite(collider.radius)) continue;
    if (collider.type === 'box' && vector(collider.center) && vector(collider.halfExtents) && collider.halfExtents.every((n) => n > 0)) continue;
    if (collider.type === 'capsule' && vector(collider.start) && vector(collider.end) && collider.radius > 0 && Number.isFinite(collider.radius) && collider.start.some((n, i) => n !== collider.end[i])) continue;
    throw new Error('invalid collision proxy');
  }
  if (data.placementClass === 'solid' && data.colliders.length === 0) throw new Error('solid asset requires collision proxies');
  return data;
}
let failed = false;
const report = [];
const present = (await readdir(directory)).filter((name) => name.endsWith('.glb')).sort();
const expectedFiles = expected.map((id) => `${id}.glb`).sort();
if (JSON.stringify(present) !== JSON.stringify(expectedFiles)) {
  failed = true;
  console.error(`Expected exactly ${expectedFiles.join(', ')}; received ${present.join(', ') || '(none)'}`);
}
for (const id of expected) {
  const file = path.join(directory, `${id}.glb`);
  try {
    const document = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(file);
    const root = document.getRoot();
    const meshes = root.listMeshes();
    const materials = root.listMaterials();
    const textures = root.listTextures();
    const images = textures.filter((texture) => texture.getImage()).length;
    const triangles = meshes.flatMap((mesh) => mesh.listPrimitives()).reduce((total, primitive) => total + (primitive.getIndices()?.getCount() ?? primitive.getAttribute('POSITION')?.getCount() ?? 0) / 3, 0);
    const primitives = meshes.flatMap((mesh) => mesh.listPrimitives()).length;
    const bounds = getBounds(root.getDefaultScene());
    const dimensions = bounds.max.map((value, index) => value - bounds.min[index]);
    if (!meshes.length || !materials.length) throw new Error('missing mesh or material');
    if (textures.some((texture) => !texture.getImage() || texture.getURI())) throw new Error('contains an external or unpacked texture');
    if (![...bounds.min, ...bounds.max, ...dimensions].every(Number.isFinite) || dimensions.some((value) => value <= 0)) throw new Error('invalid or degenerate bounds');
    if (id !== 'neon-tetra' && (bounds.min[1] < -0.0001 || bounds.max[1] <= 0)) throw new Error('base pivot is not on or above substrate Y=0');
    if (primitives > (id === 'neon-tetra' ? 5 : 6)) throw new Error(`primitive budget exceeded (${primitives})`);
    const size = (await stat(file)).size;
    const placement = await readPlacementMetadata(id);
    const item = { id, file: `${id}.glb`, bounds: { min: bounds.min, max: bounds.max, dimensions }, primitives, meshes: meshes.length, materials: materials.length, textures: images, triangles, bytes: size, ...(placement ? { placement } : {}) };
    report.push(item);
    console.log(JSON.stringify(item));
  } catch (error) { failed = true; console.error(`${id}: ${error.message}`); }
}
if (manifestPath && !failed) {
  const notes = {
    anubias: 'Compact rhizome with thick oval leaves', cryptocoryne: 'Wendtii-inspired broad crinkled green-bronze rosette',
    vallisneria: 'Long narrow curling ribbon leaves from a crown', 'river-stone': 'Rounded speckled river stone',
    'slate-stone': 'Layered dark slate stone', driftwood: 'Wide tapering arch with roots and branches',
    'neon-tetra': 'Blue stripe, rear-only red stripe, translucent-style fins and eyes',
  };
  await writeFile(manifestPath, JSON.stringify({
    format: 'glTF 2.0 binary (.glb)', upAxis: '+Y', units: 'meters', compression: 'none (decoder-free baseline)',
    pipeline: 'Blender factory-startup source export, then glTF Transform dedup + prune',
    provenance: { author: 'Project-original procedural Blender geometry and embedded palette textures', license: 'MIT', source: 'assets-source/blender/*.blend', details: 'assets-source/ASSET_PROVENANCE.md' },
    assets: report.map((item) => ({ ...item, pivot: item.id === 'neon-tetra' ? 'body center' : 'substrate base', ...(item.id === 'neon-tetra' ? { forward: '+X' } : {}), notes: notes[item.id] })),
  }, null, 2) + '\n');
}
process.exitCode = failed ? 1 : 0;
