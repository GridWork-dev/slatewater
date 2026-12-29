import { create } from 'zustand'

export type RenderQuality = 'standard' | 'reduced'
export type BuildView = 'angled' | 'top' | 'front' | 'side'
const key = 'aquascape-render-quality'
const buildViewKey = 'aquascape-build-view'
const editRoomKey = 'aquascape-edit-room-visible'
function initialQuality(): RenderQuality {
  if (typeof window === 'undefined') return 'standard'
  try { return window.localStorage.getItem(key) === 'reduced' ? 'reduced' : 'standard' }
  catch { return 'standard' }
}
function initialBuildView(): BuildView {
  if (typeof window === 'undefined') return 'angled'
  try {
    const value = window.localStorage.getItem(buildViewKey)
    return value === 'top' || value === 'front' || value === 'side' ? value : 'angled'
  } catch { return 'angled' }
}
function initialEditRoomVisible() {
  if (typeof window === 'undefined') return false
  try { return window.localStorage.getItem(editRoomKey) === 'true' } catch { return false }
}
export const useRenderSettings = create<{
  quality: RenderQuality
  buildView: BuildView
  editRoomVisible: boolean
  cameraRevision: number
  cameraFocusId: string | null
  cameraFocusRevision: number
  cameraFitRevision: number
  setQuality(quality: RenderQuality): void
  setBuildView(view: BuildView): void
  setEditRoomVisible(visible: boolean): void
  resetCamera(): void
  focusCamera(id: string): void
  fitCamera(): void
}>((set) => ({
  quality: initialQuality(), buildView: initialBuildView(), editRoomVisible: initialEditRoomVisible(), cameraRevision: 0, cameraFocusId: null, cameraFocusRevision: 0, cameraFitRevision: 0,
  setQuality: (quality) => {
    try { localStorage.setItem(key, quality) } catch { /* Optional preference storage. */ }
    set({ quality })
  },
  setBuildView: (buildView) => {
    try { localStorage.setItem(buildViewKey, buildView) } catch { /* Optional preference storage. */ }
    set({ buildView })
  },
  setEditRoomVisible: (editRoomVisible) => {
    try { localStorage.setItem(editRoomKey, String(editRoomVisible)) } catch { /* Optional preference storage. */ }
    set({ editRoomVisible })
  },
  resetCamera: () => set((state) => ({ cameraRevision: state.cameraRevision + 1 })),
  focusCamera: (cameraFocusId) => set((state) => ({ cameraFocusId, cameraFocusRevision: state.cameraFocusRevision + 1 })),
  fitCamera: () => set((state) => ({ cameraFitRevision: state.cameraFitRevision + 1 })),
}))
