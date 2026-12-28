import 'fake-indexeddb/auto'
import { expect, it, vi } from 'vitest'
import { createProfile, createWorkspace } from '../src/domain/workspace'
import { loadWorkspace, saveProfile } from '../src/persistence/workspaces'
import { useWorkspaceStore } from '../src/state/workspace-store'

const gate = vi.hoisted(() => ({ enter: null as (() => void) | null, wait: null as Promise<void> | null }))
vi.mock('../src/persistence/workspaces', async (original) => {
  const real = await original<typeof import('../src/persistence/workspaces')>()
  return { ...real, saveWorkspace: async (workspace: Parameters<typeof real.saveWorkspace>[0]) => {
    if (gate.wait) {
      const wait = gate.wait; gate.wait = null; gate.enter?.(); await wait
    }
    return real.saveWorkspace(workspace)
  } }
})

for (const operation of ['hydrate', 'complete'] as const) {
  it(`preserves edits made during the final ${operation} document write, even in the same millisecond`, async () => {
    const workspace = createWorkspace(); workspace.elapsedSeconds = 30
    for (let index = 0; index < 2; index++) workspace.tank.objects.push({ id: crypto.randomUUID(), assetId: 'cryptocoryne', position: [.04 * index, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 })
    const profile = createProfile()
    if (operation === 'hydrate') profile.portfolio.push({ workspaceId: workspace.id, name: workspace.name, bonus: true, completedAt: new Date().toISOString() })
    await saveProfile(profile)
    useWorkspaceStore.getState().replaceWorkspace(workspace)
    let release!: () => void
    const entered = new Promise<void>(resolve => { gate.enter = resolve })
    gate.wait = new Promise<void>(resolve => { release = resolve })
    const pending = operation === 'hydrate' ? useWorkspaceStore.getState().hydrateProfile() : useWorkspaceStore.getState().completeCommission()
    await entered
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(workspace.updatedAt))
    useWorkspaceStore.getState().setName('Edited during final write')
    useWorkspaceStore.getState().setEnvironment({ backingId: 'black' })
    release(); await pending
    vi.useRealTimers()
    expect(useWorkspaceStore.getState().workspace).toMatchObject({ name: 'Edited during final write', commission: { completed: true } })
    await expect(loadWorkspace(workspace.id)).resolves.toMatchObject({ name: 'Edited during final write', environment: { backingId: 'black' }, commission: { completed: true } })
  })
}
