import { useEffect } from 'react'
import { useWorkspaceStore } from '../state/workspace-store'

const RECOVERY_DEBOUNCE_MS = 1_500
const RECOVERY_MAX_WAIT_MS = 10_000

/**
 * Keeps one best-effort crash-recovery copy. It observes only committed store state;
 * terrain and placement drafts therefore cannot leak into the recovery document.
 */
export function RecoveryDriver() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let maxTimer: ReturnType<typeof setTimeout> | undefined
    let previous = useWorkspaceStore.getState()
    let recoveryResolved = false
    const save = () => {
      if (timer) clearTimeout(timer)
      if (maxTimer) clearTimeout(maxTimer)
      timer = undefined; maxTimer = undefined
      const state = useWorkspaceStore.getState()
      // A prior crash copy belongs to the recovery choice on the start screen.
      // Do not replace it until that choice has been made.
      if (recoveryResolved && !state.recovery) void state.saveRecoverySnapshot()
    }
    const schedule = () => {
      if (timer) clearTimeout(timer)
      const state = useWorkspaceStore.getState()
      if (recoveryResolved && !state.recovery && !state.gestureActive && state.isDirty) {
        timer = setTimeout(save, RECOVERY_DEBOUNCE_MS)
        maxTimer ??= setTimeout(save, RECOVERY_MAX_WAIT_MS)
      }
    }
    const unsubscribe = useWorkspaceStore.subscribe((state) => {
      const relevant = state.workspace !== previous.workspace || state.gestureActive !== previous.gestureActive || state.isDirty !== previous.isDirty || state.recovery !== previous.recovery
      previous = state
      if (relevant) schedule()
    })
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') save()
    }
    window.addEventListener('pagehide', save)
    document.addEventListener('visibilitychange', onVisibility)
    void useWorkspaceStore.getState().loadRecovery().finally(() => { recoveryResolved = true; schedule() })
    return () => {
      unsubscribe()
      if (timer) clearTimeout(timer)
      if (maxTimer) clearTimeout(maxTimer)
      window.removeEventListener('pagehide', save)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])
  return null
}
