import { getAsset } from './catalog'
import type { Workspace } from '../domain/types'

export const COMMISSION = {
  id: 'riverside-reception',
  title: 'Riverside reception',
  client: 'Riverside Studio',
  description: 'Build a planted welcome tank with layered hardscape.',
  reward: 'Unlock Vallisneria for every studio tank.',
} as const

export interface CommissionRequirement {
  id: string
  label: string
  current: number
  target: number
  met: boolean
}

export interface CommissionEvaluation {
  requirements: CommissionRequirement[]
  bonus: { label: string; met: boolean }
  ready: boolean
}

export function evaluateCommission(workspace: Workspace): CommissionEvaluation {
  const objects = workspace.tank.objects
  const hardscape = objects.filter((object) => getAsset(object.assetId)?.category === 'hardscape').length
  const plants = objects.filter((object) => getAsset(object.assetId)?.category === 'plant')
  const plantSpecies = new Set(plants.map((object) => object.assetId)).size
  const fish = objects.some((object) => getAsset(object.assetId)?.category === 'fish')
  const healthy = workspace.care.status === 'healthy'
  const requirements = [
    { id: 'hardscape', label: 'Hardscape pieces', current: hardscape, target: 2, met: hardscape >= 2 },
    { id: 'plants', label: 'Plant clumps', current: plants.length, target: 4, met: plants.length >= 4 },
    { id: 'species', label: 'Plant species', current: plantSpecies, target: 2, met: plantSpecies >= 2 },
    { id: 'observed', label: 'Observed time', current: Math.floor(workspace.elapsedSeconds), target: 30, met: workspace.elapsedSeconds >= 30 },
  ]
  const bonus = { label: 'Include fish while the tank is healthy', met: fish && healthy }
  return { requirements, bonus, ready: requirements.every((requirement) => requirement.met) }
}
