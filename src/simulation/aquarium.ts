import { getAsset } from '../content/catalog'
import type { ScapeObject, TankCare, Workspace } from '../domain/types'

const MAX_SAFE_STEP_SECONDS = 60

function clamp(value: number, minimum: number, maximum: number): number { return Math.min(maximum, Math.max(minimum, value)) }

/** Render-only scale factor. It is a game progression curve, not a biology claim. */
export function plantGrowth(workspace: Workspace, object: ScapeObject): number {
  if (getAsset(object.assetId)?.category !== 'plant') return 1
  if (workspace.care.status === 'lost') return 0.6
  const age = Math.max(0, workspace.elapsedSeconds - object.plantedAt)
  const growth = 1 - Math.exp(-age / 1_200)
  const healthFactor = 0.72 + workspace.care.health / 100 * 0.28
  return clamp((0.6 + growth * 0.55) * healthFactor, 0.6, 1.15)
}

export function careStatus(health: number, careMode: Workspace['careMode']): TankCare['status'] {
  if (careMode === 'relaxed') return health < 65 ? 'stressed' : 'healthy'
  if (health <= 0) return 'lost'
  if (health < 30) return 'sick'
  if (health < 65) return 'stressed'
  return 'healthy'
}

/** Advances a selected tank by a bounded active-play step. It never reads wall-clock time. */
export function advanceAquarium(workspace: Workspace, seconds: number): Workspace {
  if (!Number.isFinite(seconds) || seconds <= 0) return workspace
  const step = Math.min(seconds, MAX_SAFE_STEP_SECONDS)
  if (workspace.care.status === 'lost') return { ...workspace, elapsedSeconds: workspace.elapsedSeconds + step }
  const floor = workspace.careMode === 'relaxed' ? 40 : 0
  const lossPerSecond = workspace.careMode === 'relaxed' ? 0.012 : 0.02
  const health = Math.max(floor, workspace.care.health - step * lossPerSecond)
  const elapsedSeconds = workspace.elapsedSeconds + step
  return { ...workspace, elapsedSeconds, care: { ...workspace.care, health, status: careStatus(health, workspace.careMode) } }
}

export function tendAquarium(workspace: Workspace): Workspace {
  if (workspace.care.status === 'lost') return workspace
  const health = clamp(workspace.care.health + 35, 0, 100)
  return { ...workspace, care: { health, status: careStatus(health, workspace.careMode), lastTendedAt: workspace.elapsedSeconds } }
}
