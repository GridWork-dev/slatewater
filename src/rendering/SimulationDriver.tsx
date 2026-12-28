import { useEffect } from 'react'
import { useWorkspaceStore } from '../state/workspace-store'

/** Discard suspended wall-clock gaps; only the selected document can tick. */
export function SimulationDriver() {
  useEffect(() => {
    let previous = performance.now()
    const visibility = () => {
      previous = performance.now()
      useWorkspaceStore.getState().setPageVisible(!document.hidden)
    }
    visibility()
    document.addEventListener('visibilitychange', visibility)
    const timer = window.setInterval(() => {
      const now = performance.now()
      const elapsed = (now - previous) / 1000
      previous = now
      if (!document.hidden && elapsed <= 1) useWorkspaceStore.getState().tick(elapsed)
    }, 250)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', visibility) }
  }, [])
  return null
}
