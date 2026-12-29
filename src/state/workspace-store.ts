import { create } from 'zustand'
import { fitPlacement, validatePlacement } from '../editor/placement'
import { applySubstrateBrush, createSubstratePreset, getSubstrateHeight } from '../editor/terrain'
import { attachToSupport, carryAttachments, detachFromSupport, resolveAttachmentPose } from '../editor/attachments'
import { CATALOG, getAsset } from '../content/catalog'
import { evaluateCommission } from '../content/commission'
import { createProfile, createWorkspace, MAX_TANK_OBJECTS } from '../domain/workspace'
import type { CareMode, Profile, ScapeObject, SubstrateMaterial, Theme, Vec3, Workspace, WorkspaceMode } from '../domain/types'
import { clearRecoveryForSavedWorkspace, discardRecovery, loadProfile, loadRecovery, saveProfile, saveRecovery, saveWorkspace, type RecoverySnapshot } from '../persistence/workspaces'
import { advanceAquarium, careStatus, tendAquarium } from '../simulation/aquarium'
import { gestureDraft } from '../editor/gesture-draft'

const themeStorageKey = 'aquascape-theme'
const uiScaleStorageKey = 'aquascape-ui-scale'
const pixelSizeStorageKey = 'aquascape-pixel-size'
const HISTORY_LIMIT = 50
const undoStack: Workspace[] = []
const redoStack: Workspace[] = []
let completionInFlight: Promise<void> | null = null
let profileOperation: Promise<void> = Promise.resolve()
let workspaceGeneration = 0
let workspaceEditRevision = 0
let editGesture: { workspace: Workspace; isDirty: boolean } | null = null
type Station = 'catalog' | 'project' | 'collection' | 'settings' | 'tanks' | 'photos' | null
type InteractionMode = 'edit' | 'observe'

/** Serialize profile reads and writes so hydration cannot overwrite a completion reward. */
function withProfileLock<T>(operation: () => Promise<T>): Promise<T> {
  const result = profileOperation.then(operation, operation)
  profileOperation = result.then(() => undefined, () => undefined)
  return result
}
function recordWorkspaceEdit() { workspaceEditRevision += 1 }

function readTheme(): Theme { if (typeof window === 'undefined') return 'light'; try { return window.localStorage.getItem(themeStorageKey) === 'dark' ? 'dark' : 'light' } catch { return 'light' } }
function writeTheme(theme: Theme) { if (typeof window === 'undefined') return; try { window.localStorage.setItem(themeStorageKey, theme) } catch { /* Storage is optional. */ } }
function readUiScale(): 1 | 1.15 | 1.3 { if (typeof window === 'undefined') return 1.15; try { const value = window.localStorage.getItem(uiScaleStorageKey); return value === '1' ? 1 : value === '1.3' ? 1.3 : 1.15 } catch { return 1.15 } }
function writeUiScale(uiScale: 1 | 1.15 | 1.3) { if (typeof window === 'undefined') return; try { window.localStorage.setItem(uiScaleStorageKey, String(uiScale)) } catch { /* Storage is optional. */ } }
function readPixelSize(): 2 | 3 | 4 { if (typeof window === 'undefined') return 2; try { const value = window.localStorage.getItem(pixelSizeStorageKey); return value === '3' ? 3 : value === '4' ? 4 : 2 } catch { return 2 } }
function now(): string { return new Date().toISOString() }
function changed(workspace: Workspace, patch: Partial<Workspace>): Workspace { return { ...workspace, ...patch, updatedAt: now() } }
function cloneWorkspace(workspace: Workspace): Workspace { return structuredClone(workspace) }
function clamp(value: number, min: number, max: number): number { return Math.max(min, Math.min(max, value)) }
function validVector(value: Vec3): boolean { return value.every(Number.isFinite) }
function boundedPosition(tank: Workspace['tank'], position: Vec3): Vec3 { return [clamp(position[0], -tank.widthM / 2, tank.widthM / 2), clamp(position[1], 0, tank.heightM), clamp(position[2], -tank.depthM / 2, tank.depthM / 2)] }
function createObject(workspace: Workspace, assetId: string, position: Vec3): ScapeObject {
  const id = globalThis.crypto?.randomUUID?.call(globalThis.crypto)
  if (!id) throw new Error('Object placement requires crypto.randomUUID().')
  return fitPlacement(workspace.tank, { id, assetId, position: boundedPosition(workspace.tank, position), rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: workspace.elapsedSeconds })
}
function assetUnlocked(workspace: Workspace, profile: Profile, assetId: string): boolean { return workspace.mode === 'sandbox' || profile.unlockedAssetIds.includes(assetId) }
function nearbyValidPlacement(tank: Workspace['tank'], object: ScapeObject) {
  const attempts: Vec3[] = [[0, 0, 0]]
  for (const radius of [.018, .036, .054, .072, .096, .12, .15, .18]) for (let index = 0; index < 8; index++) {
    const angle = index / 8 * Math.PI * 2
    attempts.push([Math.cos(angle) * radius, 0, Math.sin(angle) * radius])
  }
  for (const offset of attempts) {
    const checked = validatePlacement(tank, { ...object, position: [object.position[0] + offset[0], object.position[1], object.position[2] + offset[2]] })
    if (checked.valid) return checked
  }
  return validatePlacement(tank, object)
}

/** Validate displayed world scales and reject fitted changes during atomic layout edits. */
export function validLayout(tank: Workspace['tank'], baseline?: Workspace['tank']): boolean {
  return tank.objects.every((object) => {
    const previous = baseline?.objects.find((item) => item.id === object.id)
    // Old saves keep their layout. Validate only changed world poses, including
    // children carried by a support and objects lifted by a terrain stroke.
    if (previous && baseline && object.assetId === previous.assetId && object.supportId === previous.supportId
      && JSON.stringify(resolveAttachmentPose(tank, object)) === JSON.stringify(resolveAttachmentPose(baseline, previous))) return true
    const world = object.supportId ? detachFromSupport(tank, object) : object
    const result = validatePlacement(tank, object)
    return result.valid && result.object.position.every((n, i) => Math.abs(n - world.position[i]) < 1e-6)
  })
}

function terrainLayout(tank: Workspace['tank']): Workspace['tank'] {
  return { ...tank, objects: tank.objects.map((object) => {
    if (!object.supportId) return object
    const pose = resolveAttachmentPose(tank, object)
    return { ...object, position: [pose.position[0], pose.position[1] - getSubstrateHeight(tank, pose.position[0], pose.position[2]), pose.position[2]], rotation: pose.rotation }
  }) }
}

export interface WorkspaceStore {
  workspace: Workspace
  isDirty: boolean
  theme: Theme
  profile: Profile
  selectedId: string | null
  placementAssetId: string | null
  interactionMode: InteractionMode
  station: Station
  manualPaused: boolean
  speed: 1 | 2 | 4
  cameraView: 'perspective' | 'front'
  pixelSize: 2 | 3 | 4
  pageVisible: boolean
  canUndo: boolean
  canRedo: boolean
  notice: string
  screen: 'start' | 'play'
  sessionStarted: boolean
  uiScale: 1 | 1.15 | 1.3
  selectedSurface: 'substrate' | null
  editorTool: 'select' | 'raise' | 'lower' | 'smooth'
  brushRadius: number
  brushStrength: number
  gestureActive: boolean
  recovery: RecoverySnapshot | null
  setName(name: string): void
  setMode(mode: WorkspaceMode): void
  setCareMode(careMode: CareMode): void
  replaceWorkspace(workspace: Workspace): void
  resetWorkspace(mode?: WorkspaceMode): void
  markSaved(): void
  /** Explicit named-document save for UI commands. Recovery never calls this. */
  saveCurrentWorkspace(): Promise<boolean>
  loadRecovery(): Promise<void>
  restoreRecovery(): Promise<void>
  discardRecovery(): Promise<void>
  saveRecoverySnapshot(): Promise<void>
  setTheme(theme: Theme): void
  setStation(value: Station): void
  setInteractionMode(value: InteractionMode): void
  setPlacementAssetId(id: string | null): void
  selectObject(id: string | null): void
  placeObject(assetId: string, position: Vec3, supportId?: string | null): void
  transformObject(id: string, partial: Partial<Pick<ScapeObject, 'position' | 'rotation' | 'scale'>>): void
  commitPlacement(id: string, object: ScapeObject, supportId: string | null): boolean
  removeObject(id: string): void
  duplicateObject(id: string): void
  attachObject(id: string, supportId: string | null): void
  undo(): void
  redo(): void
  setEnvironment(partial: Partial<Workspace['environment']>): void
  setManualPaused(value: boolean): void
  setSpeed(value: 1 | 2 | 4): void
  setCameraView(value: 'perspective' | 'front'): void
  setPixelSize(value: 2 | 3 | 4): void
  setPageVisible(value: boolean): void
  tick(realDeltaSeconds: number): void
  tendTank(): void
  completeCommission(): Promise<void>
  hydrateProfile(): Promise<void>
  loadWorkspaceAndReconcile(workspace: Workspace): Promise<void>
  setNotice(value: string): void
  setScreen(screen: 'start' | 'play'): void
  setUiScale(uiScale: 1 | 1.15 | 1.3): void
  selectSubstrate(): void
  setEditorTool(tool: 'select' | 'raise' | 'lower' | 'smooth'): void
  setBrushRadius(radius: number): void
  setBrushStrength(strength: number): void
  setSubstrateMaterial(material: SubstrateMaterial): void
  applySubstratePreset(preset: 'flat' | 'slope' | 'mound'): void
  sculptSubstrate(x: number, z: number, amount?: number): void
  beginEditGesture(): void
  commitEditGesture(): void
  cancelEditGesture(): void
}

export function getSimulationRunning(state: Pick<WorkspaceStore, 'interactionMode' | 'station' | 'manualPaused' | 'pageVisible' | 'screen' | 'gestureActive'>): boolean {
  return state.screen === 'play' && !state.gestureActive && state.interactionMode === 'observe' && state.station === null && !state.manualPaused && state.pageVisible
}

function clearHistory() { undoStack.length = 0; redoStack.length = 0 }
function capture(workspace: Workspace) { undoStack.push(cloneWorkspace(workspace)); if (undoStack.length > HISTORY_LIMIT) undoStack.shift(); redoStack.length = 0 }
/** Undo only restores the scene/editor surface; active-tank life always keeps moving forward. */
function restoreEditorSnapshot(snapshot: Workspace, living: Workspace): Workspace {
  const care = living.care.status === 'lost' || snapshot.careMode === living.careMode
    ? living.care
    : { ...living.care, status: careStatus(living.care.health, snapshot.careMode) }
  return { ...snapshot, elapsedSeconds: living.elapsedSeconds, care, commission: living.commission, updatedAt: now() }
}
function cancelSnapshot(snapshot: Workspace, living: Workspace): Workspace {
  if (snapshot.careMode === living.careMode && snapshot.elapsedSeconds === living.elapsedSeconds && JSON.stringify(snapshot.care) === JSON.stringify(living.care) && JSON.stringify(snapshot.commission) === JSON.stringify(living.commission)) return snapshot
  return { ...restoreEditorSnapshot(snapshot, living), updatedAt: living.updatedAt }
}
async function persistCommission(workspaceId: string, generation: number, commission: Workspace['commission'], fallback: Workspace, set: (partial: Partial<WorkspaceStore> | ((state: WorkspaceStore) => Partial<WorkspaceStore>)) => void, get: () => WorkspaceStore): Promise<void> {
  for (;;) {
    const state = get(), active = state.workspace.id === workspaceId && workspaceGeneration === generation
    const source = active ? state.workspace : fallback
    const revision = workspaceEditRevision
    const document = changed(source, { commission })
    await saveWorkspace(document)
    if (!active) return
    const latest = get()
    if (latest.workspace.id !== workspaceId || workspaceGeneration !== generation) return
    if (workspaceEditRevision !== revision) continue
    set((current) => current.workspace.id === workspaceId && workspaceGeneration === generation && workspaceEditRevision === revision ? { workspace: document, isDirty: false } : {})
    recordWorkspaceEdit()
    // The tank was just saved under its name, so an older recovery copy of it is not unsaved work.
    const saved = workspaceEditRevision
    try { await clearRecoveryForSavedWorkspace(document, () => get().workspace.id === workspaceId && workspaceEditRevision === saved && !get().recovery) } catch { /* The save succeeded; an extra recovery copy is harmless. */ }
    return
  }
}

export const useWorkspaceStore = create<WorkspaceStore>((set, get) => {
  const editorChange = (transform: (workspace: Workspace) => Workspace) => set((state) => {
    if (!editGesture) capture(state.workspace)
    recordWorkspaceEdit()
    return { workspace: transform(state.workspace), isDirty: true, canUndo: undoStack.length > 0, canRedo: false }
  })
  return {
    workspace: createWorkspace(), isDirty: false, theme: readTheme(), profile: createProfile(), selectedId: null, placementAssetId: null,
    interactionMode: 'observe', station: null, manualPaused: false, speed: 1, cameraView: 'perspective', pixelSize: readPixelSize(), pageVisible: true,
    canUndo: false, canRedo: false, notice: '', screen: 'start', sessionStarted: false, uiScale: readUiScale(), selectedSurface: null, editorTool: 'select', brushRadius: 0.045, brushStrength: 0.008, gestureActive: false, recovery: null,
    setName: (name) => { const value = name.trim(); if (!value) { set({ notice: 'Tank name cannot be blank.' }); return }; editorChange((workspace) => changed(workspace, { name: value })) },
    setMode: (mode) => {
      get().cancelEditGesture()
      const state = get()
      const unavailable = mode === 'studio' ? state.workspace.tank.objects.filter((object) => !assetUnlocked({ ...state.workspace, mode }, state.profile, object.assetId)) : []
      editorChange((workspace) => changed(workspace, { mode, tank: unavailable.length ? { ...workspace.tank, objects: workspace.tank.objects.filter((object) => !unavailable.some((blocked) => blocked.id === object.id)) } : workspace.tank }))
      if (unavailable.length) set({ notice: 'Locked items were removed from this career tank.' })
    },
    setCareMode: (careMode) => editorChange((workspace) => changed(workspace, { careMode, care: workspace.care.status === 'lost' ? workspace.care : { ...workspace.care, status: careStatus(workspace.care.health, careMode) } })),
    replaceWorkspace: (workspace) => { workspaceGeneration += 1; recordWorkspaceEdit(); editGesture = null; gestureDraft.clear(); clearHistory(); set({ workspace, isDirty: false, selectedId: null, placementAssetId: null, selectedSurface: null, editorTool: 'select', gestureActive: false, canUndo: false, canRedo: false, notice: '' }) },
    resetWorkspace: (mode = 'studio') => { workspaceGeneration += 1; recordWorkspaceEdit(); editGesture = null; gestureDraft.clear(); clearHistory(); set({ workspace: createWorkspace(mode), isDirty: false, selectedId: null, placementAssetId: null, selectedSurface: null, editorTool: 'select', gestureActive: false, interactionMode: 'observe', station: null, screen: 'play', sessionStarted: true, canUndo: false, canRedo: false, notice: '' }) },
    markSaved: () => set({ isDirty: false }),
    saveCurrentWorkspace: async () => {
      const snapshot = cloneWorkspace(get().workspace)
      const revision = workspaceEditRevision
      try {
        await saveWorkspace(snapshot)
        // Do not clear dirtiness if the user edited while IndexedDB was writing.
        set((state) => state.workspace.id === snapshot.id && workspaceEditRevision === revision ? { isDirty: false } : {})
        try { await clearRecoveryForSavedWorkspace(snapshot, () => get().workspace.id === snapshot.id && workspaceEditRevision === revision && !get().recovery) } catch { /* Named save succeeded; an extra recovery copy is harmless. */ }
        return true
      } catch (error) { set({ notice: 'This tank could not be saved. Try again.' }); throw error }
    },
    loadRecovery: async () => {
      try { set({ recovery: await loadRecovery() }) }
      catch { set({ recovery: null, notice: 'The recovery copy could not be read.' }) }
    },
    restoreRecovery: async () => {
      const recovery = get().recovery
      if (!recovery) return
      get().replaceWorkspace(cloneWorkspace(recovery.workspace))
      // Restoring is intentionally unsaved: it must not silently replace a named document.
      set({ isDirty: true, recovery: null, notice: 'Recovered work is open and has not been saved.' })
      // Keep the disk copy until the next checkpoint. A crash immediately after
      // restoring must not destroy the only copy of these unsaved changes.
    },
    discardRecovery: async () => {
      try { await discardRecovery(); set({ recovery: null }) }
      catch { set({ notice: 'The recovery copy could not be discarded.' }) }
    },
    saveRecoverySnapshot: async () => {
      const state = get()
      // Gesture drafts deliberately live outside workspace until their single commit.
      if (state.gestureActive || !state.isDirty) return
      try { await saveRecovery(cloneWorkspace(state.workspace)) } catch { /* Recovery is best effort. */ }
    },
    setTheme: (theme) => { writeTheme(theme); set({ theme }) },
    setStation: (station) => { if (station && station !== 'catalog') get().cancelEditGesture(); set({ station, interactionMode: station === 'catalog' ? 'edit' : get().interactionMode, placementAssetId: station === 'catalog' ? get().placementAssetId : null }) },
    setInteractionMode: (interactionMode) => { if (interactionMode !== get().interactionMode) get().cancelEditGesture(); set({ interactionMode, placementAssetId: interactionMode === 'edit' ? get().placementAssetId : null }) },
    setPlacementAssetId: (placementAssetId) => {
      if (placementAssetId !== null && !getAsset(placementAssetId)) { set({ notice: 'That catalog item is unavailable.' }); return }
      if (placementAssetId !== null) get().cancelEditGesture()
      set({ placementAssetId, interactionMode: placementAssetId === null ? get().interactionMode : 'edit', station: placementAssetId === null ? get().station : 'catalog', selectedSurface: placementAssetId === null ? get().selectedSurface : null, editorTool: placementAssetId === null ? get().editorTool : 'select' })
    },
    selectObject: (selectedId) => { get().cancelEditGesture(); set((state) => ({ selectedId: selectedId && state.workspace.tank.objects.some((object) => object.id === selectedId) ? selectedId : null, selectedSurface: null })) },
    placeObject: (assetId, position, supportId) => {
      const state = get(); const asset = getAsset(assetId)
      if (!asset) { set({ notice: 'That catalog item is unavailable.' }); return }
      if (!assetUnlocked(state.workspace, state.profile, assetId)) { set({ notice: 'Complete the project to unlock this plant.' }); return }
      if (!validVector(position)) { set({ notice: 'Choose a spot inside the tank.' }); return }
      if (state.workspace.tank.objects.length >= MAX_TANK_OBJECTS) { set({ notice: 'This tank is full.' }); return }
      const object = createObject(state.workspace, assetId, position)
      const tank = state.workspace.tank
      const parent = supportId ? tank.objects.find((item) => item.id === supportId && getAsset(item.assetId)?.category === 'hardscape') : undefined
      if (supportId && !parent) { set({ notice: 'Choose a visible hardscape surface.' }); return }
      const checked = validatePlacement(tank, parent ? attachToSupport(tank, object, parent) : object)
      if (!checked.valid) { set({ notice: checked.notice }); return }
      const placed = parent ? attachToSupport(tank, checked.object, parent) : checked.object
      editorChange((workspace) => changed(workspace, { tank: { ...workspace.tank, objects: [...workspace.tank.objects, placed] } }))
      set({ selectedId: checked.object.id })
    },
    transformObject: (id, partial) => {
      if ((partial.position && !validVector(partial.position)) || (partial.rotation && !validVector(partial.rotation)) || (partial.scale && (!validVector(partial.scale) || partial.scale.some((value) => value <= 0 || value > 4)))) { set({ notice: 'Use finite values within the tank controls.' }); return }
      if (!get().workspace.tank.objects.some((object) => object.id === id)) return
      const current = get().workspace.tank.objects.find((object) => object.id === id)!
      if (partial.position === undefined && partial.rotation === undefined && partial.scale !== undefined && partial.scale.every((value, index) => value === current.scale[index])) return
      const tank = get().workspace.tank
      const free = current.supportId ? detachFromSupport(tank, current) : current
      const desired = { ...free, ...partial, position: partial.position ? boundedPosition(tank, partial.position) : free.position,
        scale: partial.scale && current.supportId ? partial.scale.map((n, i) => n / current.scale[i] * free.scale[i]) as Vec3 : partial.scale ?? free.scale }
      // Edit gestures are guided lifts: validate the destination itself, never
      // the straight line through intervening hardscape. The interaction ghost
      // uses the same destination validator before release.
      const parent = current.supportId && !partial.position ? tank.objects.find((o) => o.id === current.supportId) : undefined
      const checked = validatePlacement(tank, parent ? attachToSupport(tank, desired, parent) : desired, id)
      if (!checked.valid) { set({ notice: checked.notice }); return }
      let moved = checked.object
      if (current.supportId && !partial.position) {
        const parent = tank.objects.find((o) => o.id === current.supportId)
        if (parent) moved = attachToSupport(tank, moved, parent)
      }
      const updates = new Map([[id, moved], ...carryAttachments(tank, current, moved).map((o) => [o.id, o] as const)])
      const proposed = { ...tank, objects: tank.objects.map((object) => updates.get(object.id) ?? object) }
      if (!validLayout(proposed, tank)) { set({ notice: 'An attached item would cross the glass or another solid. Move it first.' }); return }
      if (JSON.stringify(proposed.objects) === JSON.stringify(tank.objects)) { set({ notice: checked.notice }); return }
      editorChange((workspace) => changed(workspace, { tank: proposed }))
    },
    commitPlacement: (id, object, supportId) => {
      const tank = get().workspace.tank, current = tank.objects.find((item) => item.id === id)
      if (!current || !validVector(object.position) || !validVector(object.rotation) || !validVector(object.scale)) return false
      const free = current.supportId ? detachFromSupport(tank, current) : current
      const parent = supportId ? tank.objects.find((item) => item.id === supportId && item.id !== id && getAsset(item.assetId)?.category === 'hardscape') : undefined
      if (supportId && !parent) { set({ notice: 'Choose a visible hardscape surface.' }); return false }
      const desired = { ...free, ...object, id }
      const checked = validatePlacement(tank, parent ? attachToSupport(tank, desired, parent) : desired, id)
      if (!checked.valid) { set({ notice: checked.notice }); return false }
      let moved = checked.object
      if (supportId) {
        const parent = tank.objects.find((item) => item.id === supportId)
        if (!parent || getAsset(parent.assetId)?.category !== 'hardscape' || parent.id === id) { set({ notice: 'Choose a visible hardscape surface.' }); return false }
        moved = attachToSupport(tank, moved, parent)
      }
      const updates = new Map([[id, moved], ...carryAttachments(tank, current, moved).map((item) => [item.id, item] as const)])
      const proposed = { ...tank, objects: tank.objects.map((item) => updates.get(item.id) ?? item) }
      if (!validLayout(proposed, tank)) { set({ notice: 'That final placement would obstruct an attached item.' }); return false }
      editorChange((workspace) => changed(workspace, { tank: proposed }))
      return true
    },
    attachObject: (id, supportId) => {
      const tank = get().workspace.tank, child = tank.objects.find((o) => o.id === id)
      if (!child || getAsset(child.assetId)?.category === 'fish') return
      const free = child.supportId ? detachFromSupport(tank, child) : child
      let next = free
      if (supportId) {
        const parent = tank.objects.find((o) => o.id === supportId)
        if (!parent || getAsset(parent.assetId)?.category !== 'hardscape') return
        let ancestor: ScapeObject | undefined = parent
        while (ancestor) { if (ancestor.id === id) { set({ notice: 'An item cannot be attached to its own child.' }); return }; ancestor = tank.objects.find((o) => o.id === ancestor?.supportId) }
        next = attachToSupport(tank, free, parent)
      }
      const proposed = { ...tank, objects: tank.objects.map((o) => o.id === id ? next : o) }
      if (!validLayout(proposed, tank)) { set({ notice: 'That attachment would not fit.' }); return }
      editorChange((workspace) => changed(workspace, { tank: proposed }))
    },
    removeObject: (id) => {
      const state = get(); if (!state.workspace.tank.objects.some((object) => object.id === id)) return
      const dependents = state.workspace.tank.objects.filter((object) => object.supportId === id)
      // Preserve old saves that have no support data. Explicit attachments must be reseated before removal.
      if (dependents.length) { set({ notice: 'Move attached plants before removing their support.' }); return }
      editorChange((workspace) => changed(workspace, { tank: { ...workspace.tank, objects: workspace.tank.objects.filter((object) => object.id !== id) } })); set((current) => ({ selectedId: current.selectedId === id ? null : current.selectedId }))
    },
    duplicateObject: (id) => {
      const object = get().workspace.tank.objects.find((item) => item.id === id)
      if (!object) return
      if (!assetUnlocked(get().workspace, get().profile, object.assetId)) { set({ notice: 'That item is locked in this career tank.' }); return }
      if (get().workspace.tank.objects.length >= MAX_TANK_OBJECTS) { set({ notice: 'This tank is full.' }); return }
      // Attachment transforms are parent-local. A duplicate is a new free object,
      // so first resolve the source into tank space before applying its offset.
      const source = object.supportId ? detachFromSupport(get().workspace.tank, object) : object
      const copy = createObject(get().workspace, object.assetId, [source.position[0] + 0.025, source.position[1], source.position[2] + 0.025]); copy.rotation = [...source.rotation]; copy.scale = [...source.scale]
      const checked = nearbyValidPlacement(get().workspace.tank, copy)
      if (!checked.valid) { set({ notice: checked.notice }); return }
      editorChange((workspace) => changed(workspace, { tank: { ...workspace.tank, objects: [...workspace.tank.objects, checked.object] } }))
      set({ selectedId: checked.object.id })
    },
    undo: () => { get().cancelEditGesture(); if (!undoStack.length) return; recordWorkspaceEdit(); set((state) => { const previous = undoStack.pop(); if (!previous) return {}; redoStack.push(cloneWorkspace(state.workspace)); return { workspace: restoreEditorSnapshot(previous, state.workspace), isDirty: true, selectedId: null, canUndo: undoStack.length > 0, canRedo: true } }) },
    redo: () => { get().cancelEditGesture(); if (!redoStack.length) return; recordWorkspaceEdit(); set((state) => { const next = redoStack.pop(); if (!next) return {}; undoStack.push(cloneWorkspace(state.workspace)); return { workspace: restoreEditorSnapshot(next, state.workspace), isDirty: true, selectedId: null, canUndo: true, canRedo: redoStack.length > 0 } }) },
    setEnvironment: (partial) => editorChange((workspace) => changed(workspace, { environment: { ...workspace.environment, ...partial } })),
    setManualPaused: (manualPaused) => set({ manualPaused }), setSpeed: (speed) => set({ speed }), setCameraView: (cameraView) => set({ cameraView }), setPixelSize: (pixelSize) => { try { localStorage.setItem(pixelSizeStorageKey, String(pixelSize)) } catch { /* Optional preference. */ }; set({ pixelSize }) }, setPageVisible: (pageVisible) => set({ pageVisible }),
    tick: (realDeltaSeconds) => { const state = get(); if (!getSimulationRunning(state) || !Number.isFinite(realDeltaSeconds) || realDeltaSeconds <= 0 || realDeltaSeconds > 1) return; const workspace = advanceAquarium(state.workspace, realDeltaSeconds * state.speed); if (workspace !== state.workspace) { recordWorkspaceEdit(); set({ workspace: changed(workspace, {}), isDirty: true }) } },
    tendTank: () => {
      if (get().workspace.care.status === 'lost') { set({ notice: 'This tank is lost. Start a new tank to continue.' }); return }
      recordWorkspaceEdit(); set((state) => ({ workspace: changed(tendAquarium(state.workspace), {}), isDirty: true }))
    },
    completeCommission: () => {
      if (completionInFlight) return completionInFlight
      const origin = cloneWorkspace(get().workspace)
      if (origin.mode === 'sandbox') { set({ notice: 'Sandbox tanks do not submit client projects.' }); return Promise.resolve() }
      if (origin.commission.completed) { set({ notice: 'This project is already in your portfolio.' }); return Promise.resolve() }
      const evaluation = evaluateCommission(origin)
      if (!evaluation.ready) { set({ notice: 'Finish every project requirement first.' }); return Promise.resolve() }
      const originGeneration = workspaceGeneration
      completionInFlight = (async () => {
        const bonus = evaluation.bonus.met
        try {
          await withProfileLock(async () => {
            const profileState = await loadProfile()
            const exists = profileState.portfolio.some((entry) => entry.workspaceId === origin.id)
            const active = get().workspace
            const name = active.id === origin.id && workspaceGeneration === originGeneration ? active.name : origin.name
            const next: Profile = { ...profileState, unlockedAssetIds: [...new Set([...profileState.unlockedAssetIds, 'vallisneria'])], portfolio: exists ? profileState.portfolio : [...profileState.portfolio, { workspaceId: origin.id, name, completedAt: now(), bonus }] }
            await saveProfile(next)
            set({ profile: next })
          })
          await persistCommission(origin.id, originGeneration, { completed: true, bonus }, origin, set, get)
          set({ notice: get().workspace.id === origin.id && workspaceGeneration === originGeneration ? 'Project complete. Vallisneria unlocked.' : 'Project added to your portfolio.' })
        } catch { set({ notice: 'Progress could not be stored. Try again.' }) }
      })().finally(() => { completionInFlight = null })
      return completionInFlight
    },
    hydrateProfile: async () => {
      const current = cloneWorkspace(get().workspace)
      const generation = workspaceGeneration
      try {
        await withProfileLock(async () => {
          let profile = await loadProfile()
          const active = get().workspace
          // Hydration may wait on another profile operation. Reconcile the current in-memory
          // document only when it is still the same selected tank, never the stale snapshot.
          const target = active.id === current.id && workspaceGeneration === generation ? active : current
          const entry = profile.portfolio.find((item) => item.workspaceId === target.id)
          let commission = target.commission
          let profileChanged = false
          if (entry && !target.commission.completed) {
            commission = { completed: true, bonus: entry.bonus }
          }
          if (commission.completed && !entry) {
            profile = { ...profile, unlockedAssetIds: [...new Set([...profile.unlockedAssetIds, 'vallisneria'])], portfolio: [...profile.portfolio, { workspaceId: target.id, name: target.name, completedAt: now(), bonus: commission.bonus }] }
            profileChanged = true
          }
          if ((entry || commission.completed) && !profile.unlockedAssetIds.includes('vallisneria')) {
            profile = { ...profile, unlockedAssetIds: [...profile.unlockedAssetIds, 'vallisneria'] }
            profileChanged = true
          }
          if (profileChanged) await saveProfile(profile)
          set({ profile })
          if (commission.completed && !target.commission.completed) await persistCommission(target.id, generation, commission, target, set, get)
        })
      } catch { set({ notice: 'Progress could not be loaded on this browser.' }) }
    },
    loadWorkspaceAndReconcile: async (workspace) => {
      get().replaceWorkspace(workspace)
      await get().hydrateProfile()
    },
    setNotice: (notice) => set({ notice }),
    setScreen: (screen) => {
      if (screen === 'start') { get().cancelEditGesture(); set({ screen, station: null, placementAssetId: null, interactionMode: 'observe', selectedSurface: null, editorTool: 'select' }) }
      else set({ screen, sessionStarted: true })
    },
    setUiScale: (uiScale) => { writeUiScale(uiScale); set({ uiScale }) },
    selectSubstrate: () => { get().cancelEditGesture(); set({ selectedId: null, placementAssetId: null, selectedSurface: 'substrate', editorTool: 'select', interactionMode: 'edit', station: 'catalog' }) },
    setEditorTool: (editorTool) => { if (editorTool !== get().editorTool) get().cancelEditGesture(); set({ editorTool, selectedSurface: editorTool === 'select' ? get().selectedSurface : 'substrate', selectedId: editorTool === 'select' ? get().selectedId : null, placementAssetId: editorTool === 'select' ? get().placementAssetId : null, interactionMode: editorTool === 'select' ? get().interactionMode : 'edit' }) },
    setBrushRadius: (brushRadius) => { if (Number.isFinite(brushRadius)) set({ brushRadius: clamp(brushRadius, 0.01, 0.2) }) },
    setBrushStrength: (brushStrength) => { if (Number.isFinite(brushStrength)) set({ brushStrength: clamp(brushStrength, 0.001, 0.03) }) },
    setSubstrateMaterial: (material) => editorChange((workspace) => changed(workspace, { tank: { ...workspace.tank, substrate: { ...workspace.tank.substrate, material } } })),
    applySubstratePreset: (preset) => { const tank = get().workspace.tank; const proposed = terrainLayout({ ...tank, substrate: createSubstratePreset(tank, preset) }); if (!validLayout(proposed, tank)) { set({ notice: 'That terrain preset would obstruct an item.' }); return }; editorChange((workspace) => changed(workspace, { tank: proposed })) },
    sculptSubstrate: (x, z, amount) => {
      const state = get()
      if (!Number.isFinite(x) || !Number.isFinite(z) || !['raise', 'lower', 'smooth'].includes(state.editorTool)) return
      const strength = amount === undefined ? state.brushStrength : Math.abs(amount)
      if (!Number.isFinite(strength) || strength <= 0) return
      const source = editGesture ? (gestureDraft.get().terrain ?? state.workspace.tank.substrate) : state.workspace.tank.substrate
      const substrate = applySubstrateBrush({ ...state.workspace.tank, substrate: source }, x, z, state.editorTool as 'raise' | 'lower' | 'smooth', state.brushRadius, strength)
      if (substrate.heights.every((height, index) => height === source.heights[index])) return
      if (editGesture) { gestureDraft.setTerrain(substrate); return }
      const tank = terrainLayout({ ...state.workspace.tank, substrate })
      if (!validLayout(tank, state.workspace.tank)) { set({ notice: 'That terrain change would obstruct an item.' }); return }
      editorChange((workspace) => changed(workspace, { tank }))
    },
    beginEditGesture: () => {
      if (editGesture) return
      const state = get(); gestureDraft.clear(); editGesture = { workspace: cloneWorkspace(state.workspace), isDirty: state.isDirty }; set({ gestureActive: true })
    },
    commitEditGesture: () => {
      if (!editGesture) return
      const starting = editGesture; editGesture = null
      const current = get()
      const terrain = gestureDraft.get().terrain
      let committed = current.workspace
      if (terrain) {
        const tank = terrainLayout({ ...current.workspace.tank, substrate: terrain })
        if (!validLayout(tank, starting.workspace.tank)) { gestureDraft.clear(); set({ workspace: starting.workspace, isDirty: starting.isDirty, gestureActive: false, notice: 'Terrain stroke cancelled because an item would be obstructed.' }); return }
        committed = changed(current.workspace, { tank })
      }
      gestureDraft.clear()
      const before = { ...starting.workspace, updatedAt: '' }, after = { ...committed, updatedAt: '' }
      const didChange = JSON.stringify(before) !== JSON.stringify(after)
      if (didChange) { recordWorkspaceEdit(); capture(starting.workspace); set({ workspace: committed, isDirty: true, canUndo: undoStack.length > 0, canRedo: false, gestureActive: false }) }
      else set({ workspace: cancelSnapshot(starting.workspace, current.workspace), isDirty: current.isDirty || starting.isDirty, gestureActive: false, canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 })
    },
    cancelEditGesture: () => {
      if (!editGesture) return
      const starting = editGesture; editGesture = null
      gestureDraft.clear()
      recordWorkspaceEdit()
      set({ workspace: cancelSnapshot(starting.workspace, get().workspace), isDirty: starting.isDirty || get().workspace.commission.completed !== starting.workspace.commission.completed, gestureActive: false, canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 })
    },
  }
})

/** A convenient read-only list for collection UIs. */
export const allCatalogAssetIds = CATALOG.map((asset) => asset.id)
