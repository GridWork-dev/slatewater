import type { WorkspaceStore } from './workspace-store'

type InputState = Pick<WorkspaceStore, 'screen' | 'station' | 'interactionMode' | 'gestureActive'>

export function canManipulateScape(state: InputState): boolean {
  return state.screen === 'play' && state.interactionMode === 'edit' && (!state.station || state.station === 'catalog')
}

export function canNavigateTank(state: InputState): boolean {
  return state.screen === 'play' && !state.gestureActive && (!state.station || state.station === 'catalog')
}
