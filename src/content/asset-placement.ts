import manifest from './asset-manifest.json'
import type { Vec3 } from '../domain/types'

export type PlacementClass = 'solid' | 'rooted' | 'attached' | 'school'
export type PlacementCollider =
  | { type: 'sphere'; center: Vec3; radius: number }
  | { type: 'box'; center: Vec3; halfExtents: Vec3 }
  | { type: 'capsule'; start: Vec3; end: Vec3; radius: number }

export interface AssetPlacement {
  version: 1
  assetId: string
  placementClass: PlacementClass
  contactAnchor: Vec3
  burialM: number
  colliders: PlacementCollider[]
}

type Bounds = { min: Vec3; max: Vec3 }
const measured = new Map(manifest.assets.map((asset) => [asset.id, asset.bounds as unknown as Bounds]))
const authored = import.meta.glob('../../assets-source/metadata/*.json', { eager: true, import: 'default' }) as Record<string, Partial<AssetPlacement>>
const fallbackClass: Record<string, PlacementClass> = {
  anubias: 'attached', cryptocoryne: 'rooted', vallisneria: 'rooted', 'neon-tetra': 'school',
}

function fallback(assetId: string): AssetPlacement {
  const bounds = measured.get(assetId) ?? { min: [-0.025, 0, -0.025], max: [0.025, 0.05, 0.025] }
  const center: Vec3 = [(bounds.min[0] + bounds.max[0]) / 2, (bounds.min[1] + bounds.max[1]) / 2, (bounds.min[2] + bounds.max[2]) / 2]
  const halfExtents: Vec3 = [(bounds.max[0] - bounds.min[0]) / 2, (bounds.max[1] - bounds.min[1]) / 2, (bounds.max[2] - bounds.min[2]) / 2]
  return { version: 1, assetId, placementClass: fallbackClass[assetId] ?? 'solid', contactAnchor: [0, 0, 0], burialM: 0.008, colliders: [{ type: 'box', center, halfExtents }] }
}

const byId = new Map<string, AssetPlacement>()
for (const metadata of Object.values(authored)) {
  if (!metadata.assetId || !metadata.placementClass || !metadata.contactAnchor || !metadata.colliders) continue
  byId.set(metadata.assetId, { ...fallback(metadata.assetId), ...metadata } as AssetPlacement)
}

/** Stable placement metadata. Fallbacks keep older asset bundles editable until their JSON lane lands. */
export function getAssetPlacement(assetId: string): AssetPlacement {
  return byId.get(assetId) ?? fallback(assetId)
}

export function placementBounds(assetId: string): Bounds {
  return measured.get(assetId) ?? { min: [-0.025, 0, -0.025], max: [0.025, 0.05, 0.025] }
}
