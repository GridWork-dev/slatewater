import { beforeAll, describe, expect, it } from 'vitest'
import { attachToSupport, carryAttachments, detachFromSupport, resolveAttachmentPose, stepObjectScale } from '../src/editor/attachments'
import { getSubstrateHeight } from '../src/editor/terrain'
import { createWorkspace, parseWorkspace } from '../src/domain/workspace'
import { placementQuery } from '../src/editor/rapier-placement-query'
import { useWorkspaceStore } from '../src/state/workspace-store'

beforeAll(async () => { await placementQuery.ready() })

const close = (actual: number, expected: number) => expect(actual).toBeCloseTo(expected, 7)
const poseClose = (actual: ReturnType<typeof resolveAttachmentPose>, expected: ReturnType<typeof resolveAttachmentPose>) => {
  actual.position.forEach((value, index) => close(value, expected.position[index]))
  actual.rotation.forEach((value, index) => close(value, expected.rotation[index]))
}

function fixture() {
  const workspace = createWorkspace()
  workspace.tank.objects = [
    { id: 'parent', assetId: 'driftwood', position: [-.08, .012, -.04], rotation: [.31, -.64, .22], scale: [1.45, .72, 1.18], plantedAt: 0 },
    { id: 'child', assetId: 'anubias', position: [.035, .019, .03], rotation: [.16, .48, -.2], scale: [.82, 1.13, .91], plantedAt: 0 },
    { id: 'grandchild', assetId: 'cryptocoryne', position: [.01, .01, .02], rotation: [.1, .2, .3], scale: [1, 1, 1], plantedAt: 0 },
  ]
  // A slope makes all Y assertions exercise terrain-relative storage.
  workspace.tank.substrate.heights = workspace.tank.substrate.heights.map((_, i) => .018 + (i % 33) * .001)
  return workspace
}

describe('support attachments', () => {
  it('captures scaled quaternion parent-local transforms and carries nested descendants through repeated edits', () => {
    const workspace = fixture(); const parent = workspace.tank.objects[0]; const child = workspace.tank.objects[1]; const grandchild = workspace.tank.objects[2]
    const childWorld = resolveAttachmentPose(workspace.tank, child)
    const attachedChild = attachToSupport(workspace.tank, child, parent)
    workspace.tank.objects[1] = attachedChild
    poseClose(resolveAttachmentPose(workspace.tank, attachedChild), childWorld)
    const attachedGrandchild = attachToSupport(workspace.tank, grandchild, attachedChild)
    workspace.tank.objects[2] = attachedGrandchild
    const grandchildWorld = resolveAttachmentPose(workspace.tank, attachedGrandchild)
    const first = { ...parent, position: [.04, .025, -.055] as [number, number, number], rotation: [.72, -.24, .55] as [number, number, number], scale: [1.8, .64, .9] as [number, number, number] }
    const firstCarry = carryAttachments(workspace.tank, parent, first)
    expect(firstCarry.map((object) => object.id)).toEqual(['child', 'grandchild'])
    workspace.tank.objects = [first, ...firstCarry]
    const second = { ...first, position: [-.02, .03, .06] as [number, number, number], rotation: [-.38, .85, -.31] as [number, number, number], scale: [.63, 1.36, 1.42] as [number, number, number] }
    const secondCarry = carryAttachments(workspace.tank, first, second)
    workspace.tank.objects = [second, ...secondCarry]
    // Stored parent-local transform remains stable even as the world pose follows twice.
    expect(secondCarry[0].supportPosition).toEqual(attachedChild.supportPosition)
    expect(secondCarry[1].supportPosition).toEqual(attachedGrandchild.supportPosition)
    expect(resolveAttachmentPose(workspace.tank, secondCarry[1]).position).not.toEqual(grandchildWorld.position)
    const childPose = resolveAttachmentPose(workspace.tank, secondCarry[0])
    close(secondCarry[0].position[1], childPose.position[1] - getSubstrateHeight(workspace.tank, secondCarry[0].position[0], secondCarry[0].position[2]))
    expect(secondCarry.every((object) => Number.isFinite(object.position[1]))).toBe(true)
  })

  it('detaches with the same ground-relative world transform on a slope', () => {
    const workspace = fixture(); const parent = workspace.tank.objects[0]; const child = attachToSupport(workspace.tank, workspace.tank.objects[1], parent)
    workspace.tank.objects[1] = child
    const before = resolveAttachmentPose(workspace.tank, child)
    const detached = detachFromSupport(workspace.tank, child)
    expect(detached.supportId).toBeUndefined(); expect(detached.supportPosition).toBeUndefined(); expect(detached.supportRotation).toBeUndefined()
    poseClose(resolveAttachmentPose(workspace.tank, detached), before)
  })

  it('rejects invalid attachment save graphs while accepting legacy objects without support fields', () => {
    const workspace = fixture(); expect(parseWorkspace(workspace)).toMatchObject({ version: 3 })
    const cycle = structuredClone(workspace); cycle.tank.objects[0].supportId = 'child'; cycle.tank.objects[0].supportPosition = [0, 0, 0]; cycle.tank.objects[0].supportRotation = [0, 0, 0]
    cycle.tank.objects[1].supportId = 'parent'; cycle.tank.objects[1].supportPosition = [0, 0, 0]; cycle.tank.objects[1].supportRotation = [0, 0, 0]
    expect(() => parseWorkspace(cycle)).toThrow(/cycle/i)
    const missing = structuredClone(workspace); missing.tank.objects[1].supportId = 'unknown'; missing.tank.objects[1].supportPosition = [0, 0, 0]; missing.tank.objects[1].supportRotation = [0, 0, 0]
    expect(() => parseWorkspace(missing)).toThrow(/does not exist/i)
    const partial = structuredClone(workspace); partial.tank.objects[1].supportId = 'parent'
    expect(() => parseWorkspace(partial)).toThrow(/provided together/i)
    const duplicate = structuredClone(workspace); duplicate.tank.objects[2].id = duplicate.tank.objects[1].id
    expect(() => parseWorkspace(duplicate)).toThrow(/unique/i)
  })

  it('steps attached scale directionally across 0.5x, 1x, and 2x supports, limits, out-of-range children, undo, and redo', () => {
    const setup = (supportScale: number, childScale: number, height = 0.08, depth = 0) => {
      const workspace = createWorkspace('sandbox')
      const parent = { id: 'stone', assetId: 'river-stone', position: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number], scale: [supportScale, supportScale, supportScale] as [number, number, number], plantedAt: 0 }
      const child = { id: 'plant', assetId: 'anubias', position: [0, height, depth] as [number, number, number], rotation: [0, 0, 0] as [number, number, number], scale: [childScale, childScale, childScale] as [number, number, number], plantedAt: 0 }
      workspace.tank.objects = [parent, attachToSupport(workspace.tank, child, parent)]
      useWorkspaceStore.getState().replaceWorkspace(parseWorkspace(workspace))
    }
    const worldScale = () => {
      const tank = useWorkspaceStore.getState().workspace.tank
      return resolveAttachmentPose(tank, tank.objects.find((item) => item.id === 'plant')!).scale[0]
    }
    const step = (delta: number) => {
      const tank = useWorkspaceStore.getState().workspace.tank
      const plant = tank.objects.find((item) => item.id === 'plant')!
      useWorkspaceStore.getState().transformObject(plant.id, { scale: stepObjectScale(tank, plant, delta) })
    }

    for (const supportScale of [0.5, 1, 2]) {
      for (const [start, delta, limit] of [[0.55, -0.1, 0.5], [1.95, 0.1, 2]] as const) {
        setup(supportScale, start)
        step(delta)
        expect(worldScale()).toBeCloseTo(limit, 6)
        useWorkspaceStore.getState().undo()
        expect(worldScale()).toBeCloseTo(start, 6)
        useWorkspaceStore.getState().redo()
        expect(worldScale()).toBeCloseTo(limit, 6)
        const atLimit = useWorkspaceStore.getState().workspace
        step(delta)
        expect(useWorkspaceStore.getState().workspace).toBe(atLimit)
      }
    }

    // Child pushed below 0.5x by shrinking support: Scale - does nothing, Scale + moves toward 0.5x.
    setup(1, 0.8)
    useWorkspaceStore.getState().transformObject('stone', { scale: [0.5, 0.5, 0.5] })
    expect(worldScale()).toBeCloseTo(0.4, 6)
    const belowLimit = useWorkspaceStore.getState().workspace
    step(-0.1)
    expect(useWorkspaceStore.getState().workspace).toBe(belowLimit)
    expect(worldScale()).toBeCloseTo(0.4, 6)
    step(0.1)
    expect(worldScale()).toBeCloseTo(0.5, 6)
    useWorkspaceStore.getState().undo()
    expect(worldScale()).toBeCloseTo(0.4, 6)
    useWorkspaceStore.getState().redo()
    expect(worldScale()).toBeCloseTo(0.5, 6)

    // Child pushed above 2x by growing support: Scale + does nothing, Scale - moves toward 2x.
    setup(1, 1.04, 0.035, 0.0115)
    useWorkspaceStore.getState().transformObject('stone', { scale: [2, 2, 2] })
    expect(worldScale()).toBeCloseTo(2.08, 6)
    const aboveLimit = useWorkspaceStore.getState().workspace
    step(0.1)
    expect(useWorkspaceStore.getState().workspace).toBe(aboveLimit)
    expect(worldScale()).toBeCloseTo(2.08, 6)
    step(-0.1)
    expect(worldScale()).toBeCloseTo(1.98, 6)
    useWorkspaceStore.getState().undo()
    expect(worldScale()).toBeCloseTo(2.08, 6)
    useWorkspaceStore.getState().redo()
    expect(worldScale()).toBeCloseTo(1.98, 6)
  })
})
