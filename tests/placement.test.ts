import { beforeAll, describe, expect, it } from 'vitest'
import { createWorkspace, parseWorkspace } from '../src/domain/workspace'
import { fitPlacement, objectBounds, placementOverlap, renderedPlantGrowth, validatePlacement, sweepPlacement } from '../src/editor/placement'
import { attachToSupport } from '../src/editor/attachments'
import type { ScapeObject } from '../src/domain/types'
import { placementQuery } from '../src/editor/rapier-placement-query'

beforeAll(async () => { await placementQuery.ready() })

describe('placement in glass bounds', () => {
  const object = (id: string, assetId: string, position: ScapeObject['position']): ScapeObject => ({ id, assetId, position, rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 })
  it('rejects an oversized rotated branch without silently shrinking it', () => {
    const tank = createWorkspace().tank
    const original = tank.objects.find(o => o.assetId === 'driftwood')!
    const originalScale: [number, number, number] = [4, 4, 4]
    const result = validatePlacement(tank, { ...original, position: [4, 0, -4], rotation: [0, Math.PI / 4, 0], scale: originalScale })
    expect(result.valid).toBe(false)
    expect(result.object.scale).toEqual(originalScale)
  })
  it('clamps normal-height plants below the waterline while retaining their scale', () => {
    const tank = createWorkspace().tank
    const plant = { ...tank.objects[0], assetId: 'vallisneria' }
    const fitted = fitPlacement(tank, plant)
    expect(fitted.scale).toEqual(plant.scale)
    expect(validatePlacement(tank, plant).valid).toBe(true)
  })
  it('stops a long drag at the last viable point instead of tunnelling through stone', () => {
    const tank = createWorkspace().tank
    const stone = tank.objects.find(o => o.assetId === 'river-stone')!
    tank.objects = [stone]
    const moving = { ...stone, id: 'moving', position: [.22, 0, -.02] as [number, number, number] }
    const result = sweepPlacement(tank, moving, { ...moving, position: [-.22, 0, -.02] })
    expect(result.valid).toBe(true)
    expect(result.object.position[0]).toBeGreaterThan(-.22)
  })
  it('flags intersecting solid stones while allowing leaf envelopes to overlap when rhizomes clear', () => {
    const tank = createWorkspace().tank
    const stone = tank.objects.find(o => o.assetId === 'river-stone')!
    tank.objects = [stone]
    expect(placementOverlap(tank, { ...stone, id: 'second-stone' })).toBe(true)
    expect(placementOverlap(tank, { ...stone, id: 'leaves', assetId: 'anubias', position: [stone.position[0] + .155, stone.position[1], stone.position[2]] })).toBe(false)
  })
  it('blocks an unattached Anubias rhizome from entering unrelated stone', () => {
    const tank = createWorkspace().tank
    const stone = object('stone', 'river-stone', [0, 0, 0])
    tank.objects = [stone]
    expect(placementOverlap(tank, object('anubias', 'anubias', [0, 0, 0]))).toBe(true)
  })
  it('blocks authored rooted proxies against solids in either movement direction', () => {
    const tank = createWorkspace().tank
    const stone = object('stone', 'river-stone', [0, 0, 0])
    const root = object('root', 'cryptocoryne', [0, 0, 0])
    tank.objects = [stone]
    expect(placementOverlap(tank, root)).toBe(true)
    tank.objects = [root]
    expect(placementOverlap(tank, stone)).toBe(true)
  })
  it('allows only an attached plant’s chosen support contact', () => {
    const tank = createWorkspace().tank
    const support = object('support', 'river-stone', [0, 0, 0])
    const child = attachToSupport(tank, object('anubias', 'anubias', [0, 0, 0]), support)
    tank.objects = [support]
    expect(validatePlacement(tank, child).valid).toBe(true)
    tank.objects.push(object('other-stone', 'river-stone', [0, 0, 0]))
    expect(placementOverlap(tank, child)).toBe(true)
  })
  it('reserves mature measured plant extents for placement while capping render growth without moving saves', () => {
    const tank = createWorkspace().tank
    tank.objects = []
    const plant = object('plant', 'vallisneria', [.27, .08, 0])
    const fitted = fitPlacement(tank, plant)
    const mature = objectBounds(fitted, true)
    expect(fitted.position[0] + mature.max[0]).toBeLessThanOrEqual(tank.widthM / 2 - .0069)
    expect(fitted.position).not.toEqual(plant.position)
    const capped = renderedPlantGrowth(tank, plant, 1.15, .013)
    expect(capped).toBeLessThan(1.15)
    expect(plant.position).toEqual([.27, .08, 0])
  })
  it('keeps optional attachment fields through parse and old documents remain valid', () => {
    const workspace = createWorkspace()
    const support = workspace.tank.objects.find(object => object.assetId === 'driftwood')!
    const plant = workspace.tank.objects.find(object => object.assetId === 'anubias')!
    plant.supportId = support.id
    plant.supportPosition = [0.01, 0.02, 0]
    plant.supportRotation = [0, 0, 0]
    expect(parseWorkspace(workspace).tank.objects.find(object => object.id === plant.id)?.supportId).toBe(support.id)
    delete plant.supportId; delete plant.supportPosition; delete plant.supportRotation
    expect(parseWorkspace(workspace).tank.objects.find(object => object.id === plant.id)?.supportId).toBeUndefined()
  })
})
