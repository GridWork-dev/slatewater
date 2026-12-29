import { beforeAll, describe, expect, it } from 'vitest'
import { createWorkspace, parseWorkspace } from '../src/domain/workspace'
import { applySubstrateBrush, createSubstratePreset, getSubstrateHeight } from '../src/editor/terrain'
import { useWorkspaceStore } from '../src/state/workspace-store'
import { gestureDraft } from '../src/editor/gesture-draft'
import { placementQuery } from '../src/editor/rapier-placement-query'

beforeAll(async () => { await placementQuery.ready() })

describe('v3 substrate documents', () => {
  it('migrates v2 with a flat default terrain and rejects malformed grids', () => {
    const current = createWorkspace()
    const { substrate: _substrate, ...legacyTank } = current.tank
    const v2 = { ...current, version: 2 as const, tank: legacyTank }
    const migrated = parseWorkspace(v2)
    expect(migrated.version).toBe(3)
    expect(migrated.tank.substrate).toMatchObject({ material: 'sand', columns: 33, rows: 25 })
    expect(migrated.tank.substrate.heights).toHaveLength(825)
    expect(() => parseWorkspace({ ...migrated, tank: { ...migrated.tank, substrate: { ...migrated.tank.substrate, heights: [] } } })).toThrow()
  })

  it('samples and changes terrain without moving substrate-relative objects', () => {
    const workspace = createWorkspace()
    const originalObjects = structuredClone(workspace.tank.objects)
    const raised = applySubstrateBrush(workspace.tank, 0, 0, 'raise', 0.05, 0.01)
    const terrainTank = { ...workspace.tank, substrate: raised }
    expect(getSubstrateHeight(terrainTank, 0, 0)).toBeGreaterThan(getSubstrateHeight(workspace.tank, 0, 0))
    const lowered = applySubstrateBrush(terrainTank, 0, 0, 'lower', 0.05, 0.02)
    expect(getSubstrateHeight({ ...workspace.tank, substrate: lowered }, 0, 0)).toBeLessThan(getSubstrateHeight(workspace.tank, 0, 0))
    const smoothed = applySubstrateBrush(terrainTank, 0, 0, 'smooth', 0.05, 0.01)
    expect(getSubstrateHeight({ ...workspace.tank, substrate: smoothed }, 0, 0)).toBeLessThan(getSubstrateHeight(terrainTank, 0, 0))
    expect(workspace.tank.objects).toEqual(originalObjects)
    const mound = createSubstratePreset(workspace.tank, 'mound')
    expect(mound.heights[Math.floor(mound.rows / 2) * mound.columns + Math.floor(mound.columns / 2)]).toBeGreaterThan(mound.heights[0])
  })
})

describe('transactional edit gestures', () => {
  it('lets an unrelated edit coexist with an unchanged crowded legacy plant', () => {
    const workspace = createWorkspace('sandbox')
    workspace.tank.objects = [
      { id: 'legacy', assetId: 'vallisneria', position: [.23, .08, 0], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 },
      { id: 'stone', assetId: 'river-stone', position: [-.15, 0, 0], rotation: [0, 0, 0], scale: [.7, .7, .7], plantedAt: 0 },
    ]
    useWorkspaceStore.getState().replaceWorkspace(workspace)
    useWorkspaceStore.getState().transformObject('stone', { position: [-.12, 0, -.04] })
    expect(useWorkspaceStore.getState().workspace.tank.objects[0]).toEqual(workspace.tank.objects[0])
    expect(useWorkspaceStore.getState().workspace.tank.objects[1].position).toEqual([-.12, 0, -.04])
  })

  it('keeps earned progression when cancelling an edit gesture', () => {
    useWorkspaceStore.getState().replaceWorkspace(createWorkspace())
    useWorkspaceStore.getState().beginEditGesture()
    useWorkspaceStore.setState(state => ({ workspace: { ...state.workspace, commission: { completed: true, bonus: true } } }))
    useWorkspaceStore.getState().cancelEditGesture()
    expect(useWorkspaceStore.getState().workspace.commission).toEqual({ completed: true, bonus: true })
  })

  it('cancels a brush exactly and commits one undo record', () => {
    const workspace = createWorkspace()
    useWorkspaceStore.getState().replaceWorkspace(workspace)
    useWorkspaceStore.setState({ screen: 'play', editorTool: 'raise', selectedSurface: 'substrate', interactionMode: 'edit' })
    const before = structuredClone(useWorkspaceStore.getState().workspace)
    useWorkspaceStore.getState().beginEditGesture()
    useWorkspaceStore.getState().sculptSubstrate(0, 0)
    expect(useWorkspaceStore.getState().workspace.tank.substrate.heights).toEqual(before.tank.substrate.heights)
    expect(gestureDraft.get().terrain).not.toBeNull()
    useWorkspaceStore.getState().cancelEditGesture()
    expect(useWorkspaceStore.getState().workspace).toEqual(before)
    expect(useWorkspaceStore.getState().canUndo).toBe(false)

    useWorkspaceStore.getState().beginEditGesture()
    useWorkspaceStore.getState().sculptSubstrate(0, 0)
    useWorkspaceStore.getState().sculptSubstrate(0.01, 0)
    useWorkspaceStore.getState().commitEditGesture()
    const sculpted = structuredClone(useWorkspaceStore.getState().workspace.tank.substrate.heights)
    expect(useWorkspaceStore.getState().canUndo).toBe(true)
    useWorkspaceStore.getState().undo()
    expect(useWorkspaceStore.getState().workspace.tank.substrate.heights).toEqual(before.tank.substrate.heights)
    expect(useWorkspaceStore.getState().canUndo).toBe(false)
    expect(sculpted).not.toEqual(before.tank.substrate.heights)
  })

  it('keeps redo available after a brush stroke that changes no terrain', () => {
    useWorkspaceStore.getState().replaceWorkspace(createWorkspace())
    useWorkspaceStore.getState().setEditorTool('raise')
    useWorkspaceStore.getState().beginEditGesture()
    useWorkspaceStore.getState().sculptSubstrate(0, 0)
    useWorkspaceStore.getState().commitEditGesture()
    useWorkspaceStore.getState().undo()
    const before = structuredClone(useWorkspaceStore.getState().workspace)
    useWorkspaceStore.getState().beginEditGesture()
    useWorkspaceStore.getState().sculptSubstrate(10, 10)
    useWorkspaceStore.getState().commitEditGesture()
    expect(useWorkspaceStore.getState().workspace).toEqual(before)
    expect(useWorkspaceStore.getState().canRedo).toBe(true)
    useWorkspaceStore.getState().redo()
    expect(useWorkspaceStore.getState().workspace.tank.substrate.heights).not.toEqual(before.tank.substrate.heights)
  })

  it('treats a drag gesture as one undo and pauses at the start screen', () => {
    const workspace = createWorkspace()
    useWorkspaceStore.getState().replaceWorkspace(workspace)
    const id = workspace.tank.objects[0].id
    const before = structuredClone(workspace.tank.objects[0].position)
    useWorkspaceStore.getState().beginEditGesture()
    useWorkspaceStore.getState().transformObject(id, { position: [0.05, 0, 0] })
    useWorkspaceStore.getState().transformObject(id, { position: [0.08, 0, 0] })
    useWorkspaceStore.getState().commitEditGesture()
    useWorkspaceStore.getState().undo()
    expect(useWorkspaceStore.getState().workspace.tank.objects.find((item) => item.id === id)!.position).toEqual(before)

    useWorkspaceStore.setState({ screen: 'start', interactionMode: 'observe', station: null, manualPaused: false, pageVisible: true, gestureActive: false })
    useWorkspaceStore.getState().tick(0.5)
    expect(useWorkspaceStore.getState().workspace.elapsedSeconds).toBe(0)
  })
})
