export type AssetCategory = 'plant' | 'hardscape' | 'fish'

export interface AssetDefinition {
  id: string
  name: string
  scientificName?: string
  category: AssetCategory
  modelUrl: string
  description: string
  color: string
  defaultScale: number
  locked?: boolean
}

export interface EnvironmentPreset {
  id: string
  name: string
  color: string
}

export const CATALOG: AssetDefinition[] = [
  { id: 'anubias', name: 'Anubias', scientificName: 'Anubias barteri var. nana', category: 'plant', modelUrl: '/assets/anubias.glb', description: 'A compact, slow-growing epiphyte clump.', color: '#3e7a50', defaultScale: 1 },
  { id: 'cryptocoryne', name: 'Cryptocoryne', scientificName: 'Cryptocoryne wendtii', category: 'plant', modelUrl: '/assets/cryptocoryne.glb', description: 'A low rosette with warm green leaves.', color: '#6d8b49', defaultScale: 1 },
  { id: 'vallisneria', name: 'Vallisneria', scientificName: 'Vallisneria spiralis', category: 'plant', modelUrl: '/assets/vallisneria.glb', description: 'A tall ribbon-leaf plant for the background.', color: '#78a84c', defaultScale: 1, locked: true },
  { id: 'river-stone', name: 'River stone', category: 'hardscape', modelUrl: '/assets/river-stone.glb', description: 'A rounded pale stone.', color: '#8c8b7f', defaultScale: 1 },
  { id: 'slate-stone', name: 'Slate stone', category: 'hardscape', modelUrl: '/assets/slate-stone.glb', description: 'A layered charcoal accent.', color: '#575b61', defaultScale: 1 },
  { id: 'driftwood', name: 'Driftwood', category: 'hardscape', modelUrl: '/assets/driftwood.glb', description: 'A branching warm-wood focal point.', color: '#77523b', defaultScale: 1 },
  { id: 'neon-tetra', name: 'Neon tetra school', scientificName: 'Paracheirodon innesi', category: 'fish', modelUrl: '/assets/neon-tetra.glb', description: 'A small blue and red schooling fish.', color: '#4f9ed8', defaultScale: 1 },
]

export const ROOMS: EnvironmentPreset[] = [
  { id: 'studio', name: 'Studio', color: '#e8dbc7' },
  { id: 'greenhouse', name: 'Greenhouse', color: '#a8c89e' },
  { id: 'evening', name: 'Evening', color: '#6f719b' },
]

export const BACKINGS: EnvironmentPreset[] = [
  { id: 'neutral', name: 'Neutral', color: '#ded5c7' },
  { id: 'river', name: 'River', color: '#759ea4' },
  { id: 'midnight', name: 'Midnight', color: '#27334e' },
]

export function getAsset(id: string): AssetDefinition | undefined {
  return CATALOG.find((asset) => asset.id === id)
}
