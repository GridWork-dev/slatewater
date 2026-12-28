import { beforeAll, describe, expect, it } from 'vitest'
import { createWorkspace, parseWorkspace } from '../src/domain/workspace'
import type { ScapeObject } from '../src/domain/types'
import { placementQuery } from '../src/editor/rapier-placement-query'
import { placementOverlap } from '../src/editor/placement'
import { attachToSupport, resolveAttachmentPose } from '../src/editor/attachments'
import { gestureDraft } from '../src/editor/gesture-draft'
import { useWorkspaceStore } from '../src/state/workspace-store'

beforeAll(async () => { await placementQuery.ready() })
const object = (id: string, assetId: string, position: ScapeObject['position'], size = 1): ScapeObject => ({ id, assetId, position, rotation: [0, 0, 0], scale: [size, size, size], plantedAt: 0 })

describe('authored collision queries', () => {
  it('keeps a wood arch open while blocking its actual branch, including rotation', () => {
    const tank = createWorkspace().tank
    const wood = object('wood', 'driftwood', [0, 0, 0])
    tank.objects = [wood]
    const probe = object('probe', 'river-stone', [0, 0.01, 0], .2)
    expect(placementOverlap(tank, probe)).toBe(false)
    expect(placementOverlap(tank, { ...probe, position: [-.1, .03, 0] })).toBe(true)
    wood.rotation = [0, Math.PI / 2, 0]
    expect(placementOverlap(tank, probe)).toBe(false)
    expect(placementOverlap(tank, { ...probe, position: [0, .03, .1] })).toBe(true)
  })

  it('refreshes fixed collider height after terrain changes without any object edit', () => {
    const tank = createWorkspace().tank
    tank.objects = [object('a', 'river-stone', [0, 0, 0])]
    const probe = object('b', 'river-stone', [0, 0, 0])
    tank.substrate = { ...tank.substrate, heights: tank.substrate.heights.map(() => .012) }
    expect(placementOverlap(tank, probe)).toBe(true)
    const raised = { ...tank, substrate: { ...tank.substrate, heights: tank.substrate.heights.map(() => .1) } }
    expect(placementOverlap(raised, probe)).toBe(true)
  })
})

describe('integrated editor transactions', () => {
  it('uses the exact valid guided-lift destination across an intervening blocker', () => {
    const workspace = createWorkspace('sandbox')
    workspace.tank.objects = [
      object('moving', 'river-stone', [-.13, 0, 0], .45),
      object('blocker', 'river-stone', [0, 0, 0], .45),
    ]
    useWorkspaceStore.getState().replaceWorkspace(workspace)
    useWorkspaceStore.getState().transformObject('moving', { position: [.127, 0, 0] })
    const moved = useWorkspaceStore.getState().workspace.tank.objects.find((item) => item.id === 'moving')!
    expect(moved.position).toEqual([.127, 0, 0])
    expect(useWorkspaceStore.getState().notice).not.toContain('Applied')
  })

  it('carries a supported child atomically with the parent destination', () => {
    const workspace = createWorkspace('sandbox')
    workspace.tank.objects = [object('wood', 'driftwood', [0, 0, 0], .6), object('plant', 'anubias', [.025, .075, 0], .35)]
    useWorkspaceStore.getState().replaceWorkspace(workspace)
    useWorkspaceStore.getState().attachObject('plant', 'wood')
    useWorkspaceStore.getState().transformObject('wood', { position: [.127, 0, 0] })
    const objects = useWorkspaceStore.getState().workspace.tank.objects
    expect(objects.find((object) => object.id === 'wood')?.position[0]).toBeCloseTo(.127, 5)
    expect(objects.find((object) => object.id === 'plant')?.supportId).toBe('wood')
  })

  it('rejects an invalid carried child without committing any part of the parent change', () => {
    const workspace = createWorkspace('sandbox')
    workspace.tank.objects = [object('wood', 'driftwood', [0, 0, 0], .6), object('plant', 'anubias', [.025, .075, 0], .35)]
    useWorkspaceStore.getState().replaceWorkspace(workspace)
    useWorkspaceStore.getState().attachObject('plant', 'wood')
    const state = useWorkspaceStore.getState(); const corrupted = structuredClone(state.workspace)
    corrupted.tank.objects.find((item) => item.id === 'plant')!.supportPosition = [0, .5, 0]
    useWorkspaceStore.setState({ workspace: corrupted })
    const before = structuredClone(useWorkspaceStore.getState().workspace.tank.objects)
    const wood = before.find((item) => item.id === 'wood')!
    expect(useWorkspaceStore.getState().commitPlacement('wood', { ...wood, position: [.01, 0, 0] }, null)).toBe(false)
    expect(useWorkspaceStore.getState().workspace.tank.objects).toEqual(before)
  })
  it('rejects a terrain stroke at the waterline atomically and clears the preview', () => {
    const workspace = createWorkspace('sandbox')
    workspace.tank.objects = [object('tall', 'vallisneria', [0, .03, 0])]
    useWorkspaceStore.getState().replaceWorkspace(workspace)
    const state = useWorkspaceStore.getState()
    state.beginEditGesture()
    gestureDraft.setTerrain({ ...workspace.tank.substrate, heights: workspace.tank.substrate.heights.map(() => .1) })
    state.commitEditGesture()
    expect(useWorkspaceStore.getState().workspace).toEqual(workspace)
    expect(useWorkspaceStore.getState().canUndo).toBe(false)
    expect(gestureDraft.get().terrain).toBeNull()
    expect(useWorkspaceStore.getState().notice).toContain('cancelled')
  })

  it('carries attached plants through repeated transforms, saves the link and supports undo', () => {
    const workspace = createWorkspace('sandbox')
    workspace.tank.objects = [object('wood', 'driftwood', [0, 0, 0], .6), object('plant', 'anubias', [.025, .075, 0], .35)]
    useWorkspaceStore.getState().replaceWorkspace(workspace)
    useWorkspaceStore.getState().attachObject('plant', 'wood')
    expect(useWorkspaceStore.getState().workspace.tank.objects[1].supportId).toBe('wood')
    const attached = structuredClone(useWorkspaceStore.getState().workspace)
    useWorkspaceStore.getState().beginEditGesture()
    useWorkspaceStore.getState().transformObject('wood', { rotation: [0, Math.PI / 4, 0] })
    useWorkspaceStore.getState().transformObject('wood', { rotation: [0, Math.PI / 2, 0] })
    useWorkspaceStore.getState().commitEditGesture()
    const tank = useWorkspaceStore.getState().workspace.tank
    const plant = tank.objects[1]
    const pose = resolveAttachmentPose(tank, plant)
    expect(pose.position[0]).toBeCloseTo(0, 4)
    expect(pose.position[2]).toBeCloseTo(-.025, 4)
    expect(pose.scale[0]).toBeCloseTo(.35, 4)
    expect(parseWorkspace(useWorkspaceStore.getState().workspace).tank.objects[1].supportId).toBe('wood')
    useWorkspaceStore.getState().undo()
    expect(useWorkspaceStore.getState().workspace.tank.objects).toEqual(attached.tank.objects)
    useWorkspaceStore.getState().removeObject('wood')
    expect(useWorkspaceStore.getState().workspace.tank.objects).toHaveLength(2)
    useWorkspaceStore.getState().attachObject('plant', null)
    useWorkspaceStore.getState().removeObject('wood')
    expect(useWorkspaceStore.getState().workspace.tank.objects).toHaveLength(1)
  })

  it('duplicates an attached plant using its displayed transform, then undoes as one edit', () => {
    const workspace = createWorkspace('sandbox')
    const wood = object('wood', 'driftwood', [0, 0, 0], .8)
    const plant = object('plant', 'anubias', [.18, .13, .08], .3)
    workspace.tank.objects = [wood, attachToSupport(workspace.tank, plant, wood)]
    wood.position = [-.12, 0, 0]
    wood.rotation = [.2, Math.PI / 3, -.1]
    wood.scale = [.4, .4, .4]
    const expected = resolveAttachmentPose(workspace.tank, workspace.tank.objects[1])
    useWorkspaceStore.getState().replaceWorkspace(workspace)

    useWorkspaceStore.getState().duplicateObject('plant')

    const copy = useWorkspaceStore.getState().workspace.tank.objects.find((item) => item.id !== 'wood' && item.id !== 'plant')!
    expect(copy.supportId).toBeUndefined()
    expect(copy.position[0]).toBeCloseTo(expected.position[0] + .025, 1)
    expect(copy.position[2]).toBeCloseTo(expected.position[2] + .025, 1)
    expect(copy.rotation).toEqual(expected.rotation)
    expect(copy.scale).toEqual(expected.scale)
    useWorkspaceStore.getState().undo()
    expect(useWorkspaceStore.getState().workspace.tank.objects).toEqual(workspace.tank.objects)
  })
})
