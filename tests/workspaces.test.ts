import 'fake-indexeddb/auto'
import { createStore, get, set } from 'idb-keyval'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { evaluateCommission } from '../src/content/commission'
import { createProfile, createWorkspace, parseWorkspace } from '../src/domain/workspace'
import { clearRecoveryForSavedWorkspace, discardRecovery, loadProfile, loadRecovery, listWorkspaces, loadWorkspace, saveProfile, saveRecovery, saveWorkspace } from '../src/persistence/workspaces'
import { plantGrowth } from '../src/simulation/aquarium'
import { advanceAquarium, tendAquarium } from '../src/simulation/aquarium'
import { useWorkspaceStore } from '../src/state/workspace-store'
import { placementQuery } from '../src/editor/rapier-placement-query'

beforeAll(async () => { await placementQuery.ready() })

const testPrefix = `test-${crypto.randomUUID()}`
const testId = (suffix: string) => `${testPrefix}-${suffix}`

describe('workspace persistence', () => {
  it('round-trips isolated documents and lists newest first', async () => {
    const older = createWorkspace(); older.id = testId('older'); older.name = 'Older tank'; older.updatedAt = '2026-01-02T02:00:00.000+03:00'
    const newer = createWorkspace(); newer.id = testId('newer'); newer.name = 'Newer tank'; newer.mode = 'sandbox'; newer.updatedAt = '2026-01-02T00:00:00.000Z'
    await saveWorkspace(newer); await saveWorkspace(older)
    await expect(loadWorkspace(older.id)).resolves.toEqual(older)
    await expect(loadWorkspace(newer.id)).resolves.toEqual(newer)
    const summaries = (await listWorkspaces()).filter((summary) => summary.id === older.id || summary.id === newer.id)
    expect(summaries.map((summary) => summary.id)).toEqual([newer.id, older.id])
  })

  it('migrates a valid v1 record without dropping its scene and rejects future versions', async () => {
    const current = createWorkspace(); current.id = testId('migration')
    const { care: _care, commission: _commission, tank: currentTank, ...preV1 } = current
    const { substrate: _substrate, ...preV1Tank } = currentTank
    const legacy = { ...preV1, version: 1 as const, tank: { ...preV1Tank, objects: current.tank.objects.map(({ plantedAt: _plantedAt, ...object }) => object) } }
    const migrated = parseWorkspace(legacy)
    expect(migrated.version).toBe(3)
    expect(migrated.tank.objects.map((object) => object.assetId)).toEqual(current.tank.objects.map((object) => object.assetId))
    expect(migrated.tank.objects.every((object) => object.plantedAt === legacy.elapsedSeconds)).toBe(true)
    await expect(saveWorkspace({ ...current, version: 4 } as unknown as typeof current)).rejects.toThrow('Unsupported workspace version')
  })

  it('keeps profile separate from workspace saves', async () => {
    const profile = createProfile(); profile.unlockedAssetIds.push('vallisneria'); profile.portfolio.push({ workspaceId: testId('portfolio'), name: 'Completed', completedAt: new Date().toISOString(), bonus: true })
    await saveProfile(profile)
    await expect(loadProfile()).resolves.toEqual(profile)
    await expect(loadWorkspace(testId('missing'))).resolves.toBeNull()
  })

  it('rejects an invalid replacement before it can overwrite a good save', async () => {
    const good = createWorkspace(); good.id = testId('keep-good'); good.name = 'Keep me'
    await saveWorkspace(good)
    const invalid = { ...good, tank: { ...good.tank, objects: [{ ...good.tank.objects[0], scale: [Infinity, 1, 1] }] } }
    await expect(saveWorkspace(invalid as typeof good)).rejects.toThrow()
    expect(() => parseWorkspace({ ...good, name: '   ' })).toThrow(/blank/i)
    await expect(loadWorkspace(good.id)).resolves.toEqual(good)
  })

  it('skips corrupt saved records while listing valid ones', async () => {
    const good = createWorkspace(); good.id = testId('list-good'); await saveWorkspace(good)
    const store = createStore('aquascape-workspaces', 'documents'); await set(testId('corrupt'), { version: 3 }, store)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(await listWorkspaces()).toContainEqual({ id: good.id, name: good.name, mode: good.mode, updatedAt: good.updatedAt })
    expect(warn).toHaveBeenCalled(); warn.mockRestore()
  })

  it('keeps the latest logical document write when saves overlap', async () => {
    const older = createWorkspace(); older.id = testId('ordered-write'); older.name = 'Older revision'
    const newer = { ...older, name: 'Newer revision', updatedAt: new Date(Date.now() + 1_000).toISOString() }
    await Promise.all([saveWorkspace(older), saveWorkspace(newer)])
    await expect(loadWorkspace(older.id)).resolves.toMatchObject({ name: 'Newer revision' })
  })

  it('serializes concurrent named saves without changing the stored document format', async () => {
    const first = createWorkspace(); first.id = testId('raw-document'); first.name = 'First'
    const second = { ...first, name: 'Second', updatedAt: new Date(Date.now() + 1_000).toISOString() }
    await Promise.all([saveWorkspace(first), saveWorkspace(second)])
    const store = createStore('aquascape-workspaces', 'documents')
    await expect(get(second.id, store)).resolves.toEqual(second)
  })

  it('keeps recovery isolated from named documents and validates its envelope', async () => {
    await discardRecovery()
    const workspace = createWorkspace(); workspace.id = testId('recovery'); workspace.name = 'Crash-safe draft'
    await saveRecovery(workspace)
    await expect(loadWorkspace(workspace.id)).resolves.toBeNull()
    await expect(loadRecovery()).resolves.toMatchObject({ sourceWorkspaceId: workspace.id, workspace: { id: workspace.id, name: 'Crash-safe draft' } })
    await discardRecovery()
    await expect(loadRecovery()).resolves.toBeNull()
    const recoveryStore = createStore('aquascape-recovery', 'session')
    await set('latest', { sourceWorkspaceId: workspace.id, savedAt: 'not-a-date', workspace }, recoveryStore)
    await expect(loadRecovery()).rejects.toThrow('Invalid recovery snapshot')
    await discardRecovery()
  })

  it('clears only an exact named-save recovery snapshot and serializes concurrent recovery operations', async () => {
    await discardRecovery()
    const saved = createWorkspace(); saved.id = testId('clear-recovery'); saved.name = 'Saved copy'
    await saveRecovery(saved)
    await expect(clearRecoveryForSavedWorkspace(saved)).resolves.toBe(true)
    await expect(loadRecovery()).resolves.toBeNull()

    const edited = { ...saved, name: 'Newer recovery edit', updatedAt: new Date(Date.now() + 1_000).toISOString() }
    await saveRecovery(edited)
    await expect(clearRecoveryForSavedWorkspace(saved)).resolves.toBe(false)
    await expect(loadRecovery()).resolves.toMatchObject({ workspace: { name: 'Newer recovery edit' } })

    await Promise.all([saveRecovery(saved), clearRecoveryForSavedWorkspace(saved)])
    await expect(loadRecovery()).resolves.toBeNull()
  })

  it('does not save an in-progress gesture to recovery, then restores its committed workspace as unsaved', async () => {
    await discardRecovery()
    const workspace = createWorkspace(); workspace.id = testId('gesture-recovery')
    useWorkspaceStore.getState().replaceWorkspace(workspace)
    useWorkspaceStore.getState().setEditorTool('raise')
    useWorkspaceStore.getState().beginEditGesture()
    useWorkspaceStore.getState().sculptSubstrate(0, 0)
    await useWorkspaceStore.getState().saveRecoverySnapshot()
    await expect(loadRecovery()).resolves.toBeNull()
    useWorkspaceStore.getState().commitEditGesture()
    await useWorkspaceStore.getState().saveRecoverySnapshot()
    expect((await loadRecovery())?.workspace.tank.substrate.heights).not.toEqual(workspace.tank.substrate.heights)
    await useWorkspaceStore.getState().loadRecovery()
    await useWorkspaceStore.getState().restoreRecovery()
    expect(useWorkspaceStore.getState().workspace.id).toBe(workspace.id)
    expect(useWorkspaceStore.getState().isDirty).toBe(true)
  })
})

describe('active tank simulation', () => {
  it('has visible abstract plant growth between ten and twenty minutes', () => {
    const workspace = createWorkspace()
    const plant = workspace.tank.objects.find((object) => object.assetId === 'anubias')!
    const initial = plantGrowth(workspace, plant)
    const tenMinutes = plantGrowth({ ...workspace, elapsedSeconds: 600 }, plant)
    const twentyMinutes = plantGrowth({ ...workspace, elapsedSeconds: 1_200 }, plant)
    expect(initial).toBeLessThan(tenMinutes)
    expect(tenMinutes - initial).toBeGreaterThan(0.1)
    expect(twentyMinutes).toBeGreaterThan(tenMinutes)
  })

  it('does not advance while hidden, editing, or viewing another tank; undo does not rewind time', () => {
    const workspace = createWorkspace(); const otherTank = createWorkspace()
    useWorkspaceStore.getState().replaceWorkspace(workspace)
    useWorkspaceStore.setState({ screen: 'play', interactionMode: 'observe', station: null, pageVisible: true, manualPaused: false, speed: 1 })
    useWorkspaceStore.getState().tick(0.5)
    expect(useWorkspaceStore.getState().workspace.elapsedSeconds).toBe(0.5)
    useWorkspaceStore.setState({ pageVisible: false }); useWorkspaceStore.getState().tick(0.5)
    useWorkspaceStore.setState({ pageVisible: true, interactionMode: 'edit' }); useWorkspaceStore.getState().tick(0.5)
    useWorkspaceStore.setState({ interactionMode: 'observe', station: 'project' }); useWorkspaceStore.getState().tick(0.5)
    useWorkspaceStore.setState({ station: null, manualPaused: true }); useWorkspaceStore.getState().tick(0.5)
    useWorkspaceStore.setState({ manualPaused: false }); useWorkspaceStore.getState().tick(2)
    expect(useWorkspaceStore.getState().workspace.elapsedSeconds).toBe(0.5)
    expect(otherTank.elapsedSeconds).toBe(0)
    useWorkspaceStore.getState().setName('Before undo')
    expect(useWorkspaceStore.getState().canUndo).toBe(true)
    useWorkspaceStore.setState({ interactionMode: 'observe' })
    useWorkspaceStore.getState().tick(0.5)
    expect(useWorkspaceStore.getState().workspace.elapsedSeconds).toBe(1)
    useWorkspaceStore.getState().undo()
    expect(useWorkspaceStore.getState().workspace.name).toBe(workspace.name)
    expect(useWorkspaceStore.getState().workspace.elapsedSeconds).toBe(1)
  })

  it('holds relaxed care at its protective floor and keeps aquarist losses terminal', () => {
    const relaxed = createWorkspace()
    let depleted = relaxed
    for (let step = 0; step < 100; step += 1) depleted = advanceAquarium(depleted, 60)
    expect(depleted.care.health).toBe(40)
    expect(depleted.care.status).toBe('stressed')
    const tendedStressed = tendAquarium(depleted)
    expect(tendedStressed.care.health).toBe(75)
    expect(tendedStressed.care.status).toBe('healthy')
    expect(tendedStressed.care.lastTendedAt).toBe(depleted.elapsedSeconds)

    let aquaristDepleted = createWorkspace(); aquaristDepleted.careMode = 'aquarist'
    for (let step = 0; step < 100; step += 1) aquaristDepleted = advanceAquarium(aquaristDepleted, 60)
    expect(aquaristDepleted.care.health).toBe(0)
    expect(aquaristDepleted.care.status).toBe('lost')

    const aquarist = { ...createWorkspace(), careMode: 'aquarist' as const, care: { health: 0, status: 'lost' as const, lastTendedAt: 0 } }
    const tended = tendAquarium(aquarist)
    const switched = { ...tended, careMode: 'relaxed' as const }
    expect(tended.care.status).toBe('lost')
    expect(advanceAquarium(switched, 60).care.status).toBe('lost')
    const plant = switched.tank.objects.find((object) => object.assetId === 'anubias')!
    expect(plantGrowth({ ...switched, elapsedSeconds: 2_000 }, plant)).toBe(0.6)
  })

  it('recomputes non-lost care status across mode switches, undo, redo, live ticks, and saves', async () => {
    for (const [health, aquaristStatus, relaxedStatus] of [[20, 'sick', 'stressed'], [29, 'sick', 'stressed'], [30, 'stressed', 'stressed'], [65, 'healthy', 'healthy'], [0, 'lost', 'lost']] as const) {
      const base = { ...createWorkspace(), id: testId(`care-${health}`), careMode: 'aquarist' as const, care: { health, status: aquaristStatus, lastTendedAt: 17 } }
      useWorkspaceStore.getState().replaceWorkspace(base)
      useWorkspaceStore.getState().setCareMode('relaxed')
      expect(useWorkspaceStore.getState().workspace.care).toEqual({ health, status: relaxedStatus, lastTendedAt: 17 })
      useWorkspaceStore.getState().undo()
      expect(useWorkspaceStore.getState().workspace.careMode).toBe('aquarist')
      expect(useWorkspaceStore.getState().workspace.care).toEqual({ health, status: aquaristStatus, lastTendedAt: 17 })
      useWorkspaceStore.getState().redo()
      expect(useWorkspaceStore.getState().workspace.careMode).toBe('relaxed')
      expect(useWorkspaceStore.getState().workspace.care).toEqual({ health, status: relaxedStatus, lastTendedAt: 17 })
    }

    const ticked = { ...createWorkspace(), id: testId('care-redo-tick'), careMode: 'aquarist' as const, care: { health: 20, status: 'sick' as const, lastTendedAt: 17 } }
    useWorkspaceStore.getState().replaceWorkspace(ticked)
    useWorkspaceStore.getState().setCareMode('relaxed')
    useWorkspaceStore.getState().undo()
    useWorkspaceStore.setState({ screen: 'play', interactionMode: 'observe', station: null, manualPaused: false, pageVisible: true, gestureActive: false })
    useWorkspaceStore.getState().tick(0.25)
    const liveCare = useWorkspaceStore.getState().workspace.care
    expect(liveCare.status).toBe('sick')
    expect(liveCare.health).toBeLessThan(20)
    useWorkspaceStore.getState().redo()
    expect(useWorkspaceStore.getState().workspace.careMode).toBe('relaxed')
    expect(useWorkspaceStore.getState().workspace.care).toEqual({ health: liveCare.health, status: 'stressed', lastTendedAt: 17 })
    await useWorkspaceStore.getState().saveCurrentWorkspace()
    const reopened = await loadWorkspace(ticked.id)
    expect(reopened?.careMode).toBe('relaxed')
    expect(reopened?.care).toEqual({ health: liveCare.health, status: 'stressed', lastTendedAt: 17 })

    const lostOnTick = { ...createWorkspace(), id: testId('care-lost-tick'), careMode: 'aquarist' as const, care: { health: 0.001, status: 'sick' as const, lastTendedAt: 17 } }
    useWorkspaceStore.getState().replaceWorkspace(lostOnTick)
    useWorkspaceStore.getState().setCareMode('relaxed')
    useWorkspaceStore.getState().undo()
    useWorkspaceStore.setState({ screen: 'play', interactionMode: 'observe', station: null, manualPaused: false, pageVisible: true, gestureActive: false })
    useWorkspaceStore.getState().tick(0.5)
    expect(useWorkspaceStore.getState().workspace.care.status).toBe('lost')
    useWorkspaceStore.getState().redo()
    expect(useWorkspaceStore.getState().workspace.careMode).toBe('relaxed')
    expect(useWorkspaceStore.getState().workspace.care.status).toBe('lost')
  })
})

describe('commission progression', () => {
  it('reconciles a delayed profile completion without losing a same-tank edit', async () => {
    const workspace = createWorkspace(); workspace.id = testId('hydrate-edit')
    const profile = createProfile(); profile.portfolio.push({ workspaceId: workspace.id, name: workspace.name, completedAt: new Date().toISOString(), bonus: true })
    await saveProfile(profile)
    useWorkspaceStore.getState().replaceWorkspace(workspace)
    const hydration = useWorkspaceStore.getState().hydrateProfile()
    useWorkspaceStore.getState().setName('Edited while reconciling')
    await hydration
    expect(useWorkspaceStore.getState().workspace).toMatchObject({ name: 'Edited while reconciling', commission: { completed: true, bonus: true } })
    await expect(loadWorkspace(workspace.id)).resolves.toMatchObject({ name: 'Edited while reconciling', commission: { completed: true, bonus: true } })
  })

  it('reconciles completion when a saved tank is loaded after profile hydration', async () => {
    const completed = createWorkspace(); completed.id = testId('completed-load'); completed.commission = { completed: true, bonus: true }
    await saveWorkspace(completed)
    await saveProfile(createProfile())
    useWorkspaceStore.getState().replaceWorkspace(createWorkspace('sandbox'))
    await useWorkspaceStore.getState().hydrateProfile()

    await useWorkspaceStore.getState().loadWorkspaceAndReconcile((await loadWorkspace(completed.id))!)

    expect(useWorkspaceStore.getState().workspace.commission).toEqual(completed.commission)
    expect(useWorkspaceStore.getState().profile.portfolio).toContainEqual(expect.objectContaining({ workspaceId: completed.id, bonus: true }))
    expect(useWorkspaceStore.getState().profile.unlockedAssetIds).toContain('vallisneria')

    const profileOnly = createWorkspace(); profileOnly.id = testId('profile-load')
    await saveWorkspace(profileOnly)
    const profile = createProfile(); profile.portfolio.push({ workspaceId: profileOnly.id, name: profileOnly.name, completedAt: new Date().toISOString(), bonus: false })
    await saveProfile(profile)

    await useWorkspaceStore.getState().loadWorkspaceAndReconcile((await loadWorkspace(profileOnly.id))!)

    expect(useWorkspaceStore.getState().workspace.commission).toEqual({ completed: true, bonus: false })
    await expect(loadWorkspace(profileOnly.id)).resolves.toMatchObject({ commission: { completed: true, bonus: false } })
  })

  it('keeps profile entries from serialized hydration and completion', async () => {
    const recovered = createWorkspace(); recovered.id = testId('hydrated-completion'); recovered.commission = { completed: true, bonus: false }
    const submitting = createWorkspace(); submitting.id = testId('submitted-completion'); submitting.elapsedSeconds = 30
    submitting.tank.objects.push(
      { id: testId('serialized-crypt-1'), assetId: 'cryptocoryne', position: [-0.04, 0, -0.03], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 },
      { id: testId('serialized-crypt-2'), assetId: 'cryptocoryne', position: [0.04, 0, 0.03], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 },
    )
    await saveProfile(createProfile())
    useWorkspaceStore.getState().replaceWorkspace(recovered)
    const hydration = useWorkspaceStore.getState().hydrateProfile()
    useWorkspaceStore.getState().replaceWorkspace(submitting)
    const completion = useWorkspaceStore.getState().completeCommission()

    await Promise.all([hydration, completion])

    const entries = (await loadProfile()).portfolio.map((entry) => entry.workspaceId)
    expect(entries).toEqual(expect.arrayContaining([recovered.id, submitting.id]))
    expect(useWorkspaceStore.getState().profile.portfolio.map((entry) => entry.workspaceId)).toEqual(expect.arrayContaining([recovered.id, submitting.id]))
  })

  it('keeps a same-tank edit made while completion persistence is pending', async () => {
    const workspace = createWorkspace(); workspace.id = testId('completion-edit'); workspace.elapsedSeconds = 30
    workspace.tank.objects.push(
      { id: testId('completion-edit-crypt-1'), assetId: 'cryptocoryne', position: [-0.04, 0, -0.03], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 },
      { id: testId('completion-edit-crypt-2'), assetId: 'cryptocoryne', position: [0.04, 0, 0.03], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 },
    )
    await saveProfile(createProfile())
    useWorkspaceStore.getState().replaceWorkspace(workspace)
    const completion = useWorkspaceStore.getState().completeCommission()
    useWorkspaceStore.getState().setName('Edited during submission')
    await completion
    expect(useWorkspaceStore.getState().workspace).toMatchObject({ name: 'Edited during submission', commission: { completed: true } })
    await expect(loadWorkspace(workspace.id)).resolves.toMatchObject({ name: 'Edited during submission', commission: { completed: true } })
  })

  it('requires a valid scene and stores one global reward per workspace', async () => {
    const workspace = createWorkspace(); workspace.id = testId('commission'); workspace.elapsedSeconds = 30
    const singleSpecies = structuredClone(workspace)
    singleSpecies.tank.objects.push(
      { id: testId('anub-1'), assetId: 'anubias', position: [-0.04, 0, -0.03], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 },
      { id: testId('anub-2'), assetId: 'anubias', position: [0.04, 0, 0.03], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 },
    )
    expect(evaluateCommission(singleSpecies).ready).toBe(false)
    workspace.tank.objects.push(
      { id: testId('crypt-1'), assetId: 'cryptocoryne', position: [-0.04, 0, -0.03], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 },
      { id: testId('crypt-2'), assetId: 'cryptocoryne', position: [0.04, 0, 0.03], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 },
    )
    expect(evaluateCommission({ ...workspace, elapsedSeconds: 10 }).ready).toBe(false)
    expect(evaluateCommission({ ...workspace, care: { health: 50, status: 'stressed', lastTendedAt: 0 } }).bonus.met).toBe(false)
    expect(evaluateCommission(workspace).ready).toBe(true)
    expect(evaluateCommission(workspace).bonus.met).toBe(true)
    useWorkspaceStore.getState().replaceWorkspace(workspace)
    useWorkspaceStore.setState({ profile: createProfile() })
    await useWorkspaceStore.getState().completeCommission()
    await useWorkspaceStore.getState().completeCommission()
    const state = useWorkspaceStore.getState()
    expect(state.workspace.commission.completed).toBe(true)
    expect(state.profile.unlockedAssetIds).toContain('vallisneria')
    expect(state.profile.portfolio.filter((entry) => entry.workspaceId === workspace.id)).toHaveLength(1)
  })

  it('leaves a delivered tank saved, with no recovery copy to restore', async () => {
    const workspace = createWorkspace(); workspace.id = testId('delivered-clean'); workspace.elapsedSeconds = 30
    workspace.tank.objects.push(
      { id: testId('clean-crypt-1'), assetId: 'cryptocoryne', position: [-0.04, 0, -0.03], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 },
      { id: testId('clean-crypt-2'), assetId: 'cryptocoryne', position: [0.04, 0, 0.03], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 },
    )
    await saveProfile(createProfile())
    useWorkspaceStore.getState().replaceWorkspace(workspace)
    useWorkspaceStore.setState({ profile: createProfile(), recovery: null, isDirty: true })
    await useWorkspaceStore.getState().saveRecoverySnapshot()
    await expect(loadRecovery()).resolves.toMatchObject({ sourceWorkspaceId: workspace.id })

    await useWorkspaceStore.getState().completeCommission()

    expect(useWorkspaceStore.getState().isDirty).toBe(false)
    await expect(loadWorkspace(workspace.id)).resolves.toEqual(useWorkspaceStore.getState().workspace)
    await expect(loadRecovery()).resolves.toBeNull()
    useWorkspaceStore.getState().setName('Changed after delivery')
    expect(useWorkspaceStore.getState().isDirty).toBe(true)
  })

  it('rejects sandbox submission and never completes a tank selected after the async save starts', async () => {
    const sandbox = createWorkspace('sandbox'); sandbox.id = testId('sandbox'); sandbox.elapsedSeconds = 30
    sandbox.tank.objects.push(
      { id: testId('sandbox-crypt-1'), assetId: 'cryptocoryne', position: [-0.04, 0, -0.03], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 },
      { id: testId('sandbox-crypt-2'), assetId: 'cryptocoryne', position: [0.04, 0, 0.03], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 },
    )
    expect(evaluateCommission(sandbox).ready).toBe(true)
    useWorkspaceStore.getState().replaceWorkspace(sandbox)
    useWorkspaceStore.setState({ profile: createProfile() })
    await useWorkspaceStore.getState().completeCommission()
    expect(useWorkspaceStore.getState().workspace.commission.completed).toBe(false)
    expect(useWorkspaceStore.getState().profile.unlockedAssetIds).not.toContain('vallisneria')

    const origin = createWorkspace(); origin.id = testId('origin'); origin.elapsedSeconds = 30
    origin.tank.objects.push(
      { id: testId('race-crypt-1'), assetId: 'cryptocoryne', position: [-0.04, 0, -0.03], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 },
      { id: testId('race-crypt-2'), assetId: 'cryptocoryne', position: [0.04, 0, 0.03], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 },
    )
    const other = createWorkspace(); other.id = testId('other')
    useWorkspaceStore.getState().replaceWorkspace(origin)
    useWorkspaceStore.setState({ profile: createProfile() })
    const completion = useWorkspaceStore.getState().completeCommission()
    useWorkspaceStore.getState().replaceWorkspace(other)
    await completion
    expect(useWorkspaceStore.getState().workspace.id).toBe(other.id)
    expect(useWorkspaceStore.getState().workspace.commission.completed).toBe(false)
    await expect(loadWorkspace(origin.id)).resolves.toMatchObject({ commission: { completed: true } })
    expect(useWorkspaceStore.getState().profile.portfolio.filter((entry) => entry.workspaceId === origin.id)).toHaveLength(1)
  })

  it('keeps a failed submission retryable without reporting completion', async () => {
    const workspace = createWorkspace(); workspace.id = testId('retry'); workspace.elapsedSeconds = 30
    workspace.tank.objects.push(
      { id: testId('retry-crypt-1'), assetId: 'cryptocoryne', position: [-0.04, 0, -0.03], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 },
      { id: testId('retry-crypt-2'), assetId: 'cryptocoryne', position: [0.04, 0, 0.03], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 },
    )
    useWorkspaceStore.getState().replaceWorkspace(workspace); useWorkspaceStore.setState({ profile: createProfile() })
    vi.stubGlobal('indexedDB', undefined)
    await useWorkspaceStore.getState().completeCommission()
    expect(useWorkspaceStore.getState().workspace.commission.completed).toBe(false)
    expect(useWorkspaceStore.getState().notice).toContain('could not be stored')
    vi.unstubAllGlobals()
    await useWorkspaceStore.getState().completeCommission()
    expect(useWorkspaceStore.getState().workspace.commission.completed).toBe(true)
  })

  it('does not bring sandbox-only Vallisneria into a career tank and selects placed objects', () => {
    const sandbox = createWorkspace('sandbox')
    sandbox.tank.objects.push({ id: testId('sandbox-val'), assetId: 'vallisneria', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 })
    useWorkspaceStore.getState().replaceWorkspace(sandbox); useWorkspaceStore.setState({ profile: createProfile() })
    useWorkspaceStore.getState().setMode('studio')
    expect(useWorkspaceStore.getState().workspace.tank.objects.some((object) => object.assetId === 'vallisneria')).toBe(false)
    useWorkspaceStore.getState().setStation('catalog'); useWorkspaceStore.getState().setPlacementAssetId('river-stone')
    expect(useWorkspaceStore.getState().interactionMode).toBe('edit')
    expect(useWorkspaceStore.getState().station).toBe('catalog')
    useWorkspaceStore.getState().placeObject('river-stone', [0, 0, 0])
    const placedId = useWorkspaceStore.getState().selectedId
    // The full starter composition may have no solid clearance; guided placement reports that rather than clipping.
    if (placedId) { useWorkspaceStore.getState().duplicateObject(placedId); expect(useWorkspaceStore.getState().selectedId).not.toBe(placedId) }
    else expect(useWorkspaceStore.getState().notice).toContain('overlaps')
  })
})
