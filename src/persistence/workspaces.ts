import { createStore, del, entries, get, set } from 'idb-keyval'
import { createProfile, parseProfile, parseWorkspace } from '../domain/workspace'
import type { Profile, SavedWorkspaceSummary, Workspace } from '../domain/types'

// Not the name of the game. Changing these names would lose every saved tank.
const DATABASE_NAME = 'aquascape-workspaces'
const STORE_NAME = 'documents'
const PROFILE_DATABASE_NAME = 'aquascape-profile'
const PROFILE_STORE_NAME = 'global'
const PROFILE_KEY = 'profile'
const RECOVERY_DATABASE_NAME = 'aquascape-recovery'
const RECOVERY_STORE_NAME = 'session'
const RECOVERY_KEY = 'latest'
let workspaceStore: ReturnType<typeof createStore> | undefined
let profileStore: ReturnType<typeof createStore> | undefined
let recoveryStore: ReturnType<typeof createStore> | undefined
const documentOperations = new Map<string, Promise<void>>()
let recoveryOperation: Promise<void> = Promise.resolve()
export interface RecoverySnapshot { sourceWorkspaceId: string; savedAt: string; workspace: Workspace }

function getWorkspaceStore(): ReturnType<typeof createStore> {
  if (typeof indexedDB === 'undefined') throw new Error('IndexedDB is unavailable in this environment.')
  workspaceStore ??= createStore(DATABASE_NAME, STORE_NAME)
  return workspaceStore
}
function getProfileStore(): ReturnType<typeof createStore> {
  if (typeof indexedDB === 'undefined') throw new Error('IndexedDB is unavailable in this environment.')
  profileStore ??= createStore(PROFILE_DATABASE_NAME, PROFILE_STORE_NAME)
  return profileStore
}
function getRecoveryStore(): ReturnType<typeof createStore> {
  if (typeof indexedDB === 'undefined') throw new Error('IndexedDB is unavailable in this environment.')
  recoveryStore ??= createStore(RECOVERY_DATABASE_NAME, RECOVERY_STORE_NAME)
  return recoveryStore
}

function serializeDocument<T>(id: string, operation: () => Promise<T>): Promise<T> {
  const previous = documentOperations.get(id) ?? Promise.resolve()
  const result = previous.then(operation, operation)
  documentOperations.set(id, result.then(() => undefined, () => undefined))
  return result
}
function serializeRecovery<T>(operation: () => Promise<T>): Promise<T> {
  const result = recoveryOperation.then(operation, operation)
  recoveryOperation = result.then(() => undefined, () => undefined)
  return result
}

/** Validates before any write, so invalid edits cannot replace a good save. */
export async function saveWorkspace(workspace: Workspace): Promise<void> {
  const document = parseWorkspace(workspace)
  await serializeDocument(document.id, async () => { await set(document.id, document, getWorkspaceStore()) })
}
/** Returns null for an absent document and rejects malformed persisted data. */
export async function loadWorkspace(id: string): Promise<Workspace | null> { const document = await get<unknown>(id, getWorkspaceStore()); return document === undefined ? null : parseWorkspace(document) }
export async function listWorkspaces(): Promise<SavedWorkspaceSummary[]> {
  const documents = await entries<string, unknown>(getWorkspaceStore())
  const summaries: SavedWorkspaceSummary[] = []
  for (const [id, document] of documents) {
    try { const workspace = parseWorkspace(document); summaries.push({ id: workspace.id, name: workspace.name, mode: workspace.mode, updatedAt: workspace.updatedAt }) }
    catch (error) { console.warn(`Ignoring invalid saved workspace ${id}.`, error) }
  }
  return summaries.sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
}
/** Profile has its own database so workspace schema upgrades cannot strand global progression. */
export async function loadProfile(): Promise<Profile> { const profile = await get<unknown>(PROFILE_KEY, getProfileStore()); return profile === undefined ? createProfile() : parseProfile(profile) }
export async function saveProfile(profile: Profile): Promise<void> { await set(PROFILE_KEY, parseProfile(profile), getProfileStore()) }

/** Recovery is deliberately a separate one-slot store and never appears in named saves. */
export async function saveRecovery(workspace: Workspace): Promise<void> {
  const document = parseWorkspace(workspace)
  await serializeRecovery(async () => { await set(RECOVERY_KEY, { sourceWorkspaceId: document.id, savedAt: new Date().toISOString(), workspace: document } satisfies RecoverySnapshot, getRecoveryStore()) })
}
export async function loadRecovery(): Promise<RecoverySnapshot | null> {
  return serializeRecovery(async () => {
    const value = await get<unknown>(RECOVERY_KEY, getRecoveryStore())
    if (value === undefined) return null
    if (typeof value !== 'object' || value === null) throw new Error('Invalid recovery snapshot.')
    const snapshot = value as { sourceWorkspaceId?: unknown; savedAt?: unknown; workspace?: unknown }
    if (typeof snapshot.sourceWorkspaceId !== 'string' || typeof snapshot.savedAt !== 'string' || Number.isNaN(Date.parse(snapshot.savedAt))) throw new Error('Invalid recovery snapshot.')
    const workspace = parseWorkspace(snapshot.workspace)
    if (workspace.id !== snapshot.sourceWorkspaceId) throw new Error('Recovery workspace identity does not match its source.')
    return { sourceWorkspaceId: snapshot.sourceWorkspaceId, savedAt: snapshot.savedAt, workspace }
  })
}
export async function discardRecovery(): Promise<void> { await serializeRecovery(async () => { await del(RECOVERY_KEY, getRecoveryStore()) }) }

/** Clear an exact copy, or an older same-tank copy while a caller's edit revision is still current. */
export async function clearRecoveryForSavedWorkspace(workspace: Workspace, isStillCurrent?: () => boolean): Promise<boolean> {
  const document = parseWorkspace(workspace)
  return serializeRecovery(async () => {
    const value = await get<unknown>(RECOVERY_KEY, getRecoveryStore())
    if (value === undefined || typeof value !== 'object' || value === null) return false
    const snapshot = value as { sourceWorkspaceId?: unknown; workspace?: unknown }
    if (snapshot.sourceWorkspaceId !== document.id) return false
    try {
      // Schema normalization makes this a stable, full-document equality check.
      if (isStillCurrent ? !isStillCurrent() : JSON.stringify(parseWorkspace(snapshot.workspace)) !== JSON.stringify(document)) return false
    } catch { return false }
    await del(RECOVERY_KEY, getRecoveryStore())
    return true
  })
}
