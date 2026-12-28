import { DEFAULT_SUBSTRATE_HEIGHT, MAX_SUBSTRATE_HEIGHT, MIN_SUBSTRATE_HEIGHT, defaultSubstrate as makeDefaultSubstrate } from '../domain/workspace'
import type { Substrate, Workspace } from '../domain/types'

export type SubstrateBrushMode = 'raise' | 'lower' | 'smooth'
export type SubstratePreset = 'flat' | 'slope' | 'mound'
export { type Substrate } from '../domain/types'

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const index = (substrate: Substrate, column: number, row: number) => row * substrate.columns + column
const maxHeight = (tank: Workspace['tank']) => Math.min(MAX_SUBSTRATE_HEIGHT, tank.heightM - 0.01)

export function defaultSubstrate(): Substrate { return makeDefaultSubstrate() }

/** Triangle sampling matches the indexed grid renderer, including tank edges. */
export function getSubstrateHeight(tank: Workspace['tank'], x: number, z: number): number {
  const substrate = tank.substrate
  const normalizedX = clamp((x + tank.widthM / 2) / tank.widthM, 0, 1) * (substrate.columns - 1)
  const normalizedZ = clamp((z + tank.depthM / 2) / tank.depthM, 0, 1) * (substrate.rows - 1)
  const x0 = Math.floor(normalizedX), z0 = Math.floor(normalizedZ)
  const x1 = Math.min(substrate.columns - 1, x0 + 1), z1 = Math.min(substrate.rows - 1, z0 + 1)
  const tx = normalizedX - x0, tz = normalizedZ - z0
  const a = substrate.heights[index(substrate, x0, z0)], b = substrate.heights[index(substrate, x1, z0)]
  const c = substrate.heights[index(substrate, x0, z1)], d = substrate.heights[index(substrate, x1, z1)]
  return tx + tz <= 1 ? a + (b - a) * tx + (c - a) * tz : d + (c - d) * (1 - tx) + (b - d) * (1 - tz)
}

export function applySubstrateBrush(tank: Workspace['tank'], x: number, z: number, mode: SubstrateBrushMode, radius: number, amount: number): Substrate {
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(radius) || !Number.isFinite(amount) || radius <= 0 || amount < 0) return tank.substrate
  const substrate = tank.substrate
  const heights = [...substrate.heights]
  const safeMax = maxHeight(tank)
  for (let row = 0; row < substrate.rows; row += 1) for (let column = 0; column < substrate.columns; column += 1) {
    const px = -tank.widthM / 2 + (column / (substrate.columns - 1)) * tank.widthM
    const pz = -tank.depthM / 2 + (row / (substrate.rows - 1)) * tank.depthM
    const distance = Math.hypot(px - x, pz - z)
    if (distance > radius) continue
    const weight = 1 - distance / radius
    const current = substrate.heights[index(substrate, column, row)]
    if (mode === 'smooth') {
      let total = 0, count = 0
      for (let dz = -1; dz <= 1; dz += 1) for (let dx = -1; dx <= 1; dx += 1) {
        const neighborX = column + dx, neighborZ = row + dz
        if (neighborX >= 0 && neighborX < substrate.columns && neighborZ >= 0 && neighborZ < substrate.rows) { total += substrate.heights[index(substrate, neighborX, neighborZ)]; count += 1 }
      }
      heights[index(substrate, column, row)] = clamp(current + ((total / count) - current) * Math.min(1, amount / 0.01) * weight, MIN_SUBSTRATE_HEIGHT, safeMax)
    } else heights[index(substrate, column, row)] = clamp(current + (mode === 'raise' ? amount : -amount) * weight, MIN_SUBSTRATE_HEIGHT, safeMax)
  }
  return { ...substrate, heights }
}

export function createSubstratePreset(tank: Workspace['tank'], preset: SubstratePreset): Substrate {
  const substrate = tank.substrate
  const safeMax = maxHeight(tank)
  const heights = substrate.heights.map((_, i) => {
    const column = i % substrate.columns, row = Math.floor(i / substrate.columns)
    const x = column / (substrate.columns - 1), z = row / (substrate.rows - 1)
    if (preset === 'flat') return DEFAULT_SUBSTRATE_HEIGHT
    if (preset === 'slope') return clamp(0.016 + z * 0.052, MIN_SUBSTRATE_HEIGHT, safeMax)
    const radial = Math.hypot(x - 0.5, z - 0.5) / Math.SQRT1_2
    return clamp(0.02 + Math.max(0, 1 - radial) * 0.055, MIN_SUBSTRATE_HEIGHT, safeMax)
  })
  return { ...substrate, heights }
}
