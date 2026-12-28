import { describe, expect, it } from 'vitest'
import { attachToSupport, carryAttachments, detachFromSupport, resolveAttachmentPose } from '../src/editor/attachments'
import { createWorkspace, parseWorkspace } from '../src/domain/workspace'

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
})
