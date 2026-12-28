import { useSyncExternalStore } from 'react'
import type { ScapeObject, Substrate } from '../domain/types'

/** Pointer-frequency editor state. This is intentionally outside Workspace and IndexedDB. */
type Draft = { object: ScapeObject | null; terrain: Substrate | null; revision: number }
let draft: Draft = { object: null, terrain: null, revision: 0 }
const listeners = new Set<() => void>()
const publish = () => { draft = { ...draft, revision: draft.revision + 1 }; listeners.forEach((listener) => listener()) }
export const gestureDraft = {
  get: () => draft,
  setObject: (object: ScapeObject | null) => { draft = { ...draft, object }; publish() },
  setTerrain: (terrain: Draft['terrain']) => { draft = { ...draft, terrain }; publish() },
  clear: () => { if (!draft.object && !draft.terrain) return; draft = { ...draft, object: null, terrain: null }; publish() },
  subscribe: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener) },
}
export function useGestureDraft() { return useSyncExternalStore(gestureDraft.subscribe, gestureDraft.get, gestureDraft.get) }
