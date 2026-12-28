import { _roots } from '@react-three/fiber'
import { createWorkspace, MAX_TANK_OBJECTS } from '../domain/workspace'
import type { ScapeObject, Workspace } from '../domain/types'
import { useWorkspaceStore } from '../state/workspace-store'
import { gestureDraft } from '../editor/gesture-draft'
import { placementQuery } from '../editor/rapier-placement-query'
import { useRenderSettings } from '../state/render-settings'
import { loadRecovery, loadWorkspace, saveWorkspace } from '../persistence/workspaces'
import { loadPhotos } from '../observation/photos'

type Fixture = 'starter' | 'plants20' | 'schools' | 'max80'

/** Stress layouts deliberately overlap foliage; they are render fixtures, not editor examples. */
function fixture(kind: Fixture): Workspace {
  const scene = createWorkspace('sandbox')
  scene.id = `qa-${kind}`
  scene.name = `QA ${kind}`
  scene.elapsedSeconds = 1200
  scene.environment.backingId = 'midnight'
  scene.updatedAt = '2026-09-10T00:00:00.000Z'
  if (kind !== 'starter') {
    const count = kind === 'plants20' ? 20 : kind === 'schools' ? 8 : MAX_TANK_OBJECTS
    scene.tank.objects = Array.from({ length: count }, (_, i): ScapeObject => {
      const fish = kind === 'schools' || (kind === 'max80' && i % 10 === 0)
      return {
        id: `qa-${kind}-${i}`,
        assetId: fish ? 'neon-tetra' : ['anubias', 'cryptocoryne', 'vallisneria'][i % 3],
        position: [-0.23 + (i % 8) * 0.064, fish ? 0.14 : 0, -0.095 + (Math.floor(i / 8) % 5) * 0.047],
        rotation: [0, (i % 7) * 0.42, 0], scale: fish ? [1, 1, 1] : [0.65, 0.65, 0.65], plantedAt: 0,
      }
    })
  } else scene.tank.objects = scene.tank.objects.map((object, i) => ({ ...object, id: `qa-starter-${i}` }))
  return scene
}

function renderer() {
  const canvas = document.querySelector('canvas')
  if (!canvas) throw new Error('No game canvas')
  const state = _roots.get(canvas)?.store.getState()
  if (!state) throw new Error('Renderer not ready')
  return state
}

function stats() {
  const { gl } = renderer()
  const context = gl.getContext()
  const debug = context.getExtension('WEBGL_debug_renderer_info')
  return {
    scene: useWorkspaceStore.getState().workspace.name,
    viewport: [innerWidth, innerHeight], buffer: [gl.domElement.width, gl.domElement.height],
    render: { ...gl.info.render }, memory: { ...gl.info.memory }, programs: gl.info.programs?.length,
    gpu: debug ? context.getParameter(debug.UNMASKED_RENDERER_WEBGL) : context.getParameter(context.RENDERER),
    userAgent: navigator.userAgent,
  }
}

async function measure(frames = 180) {
  const intervals: number[] = []
  let previous = 0
  await new Promise<void>((resolve) => {
    function frame(time: number) {
      if (previous) intervals.push(time - previous)
      previous = time
      if (intervals.length >= frames) resolve()
      else requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  })
  const sorted = intervals.slice().sort((a, b) => a - b)
  const percentile = (p: number) => Number(sorted[Math.floor((sorted.length - 1) * p)].toFixed(2))
  return { ...stats(), frames, frameIntervalsMs: { p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), max: sorted.at(-1) }, note: 'requestAnimationFrame cadence, not GPU duration; warm assets before sampling' }
}

const harness = {
  fixture, store: useWorkspaceStore, settings: useRenderSettings, renderer, stats, measure, draft: gestureDraft, ready: () => placementQuery.ready(),
  persistence: { loadWorkspace, saveWorkspace, loadRecovery, loadPhotos },
  load(kind: Fixture) {
    useWorkspaceStore.getState().replaceWorkspace(fixture(kind))
    useWorkspaceStore.setState({ screen: 'play', station: null, interactionMode: 'observe', manualPaused: false, sessionStarted: true, pageVisible: true })
  },
}

Object.assign(window, { __aquascapeQA: harness })

export type AquascapeQA = typeof harness
