import { useEffect, useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { Mesh } from 'three'
import { assetUrl } from '../content/asset-url'
import { useWorkspaceStore } from '../state/workspace-store'

/** Authored room coordinates preserve the tabletop and empty tank volume. */
export function StudioEnvironment({ visible = true }: { visible?: boolean }) {
  const { scene: source } = useGLTF(assetUrl('/assets/environments/studio-room.glb'))
  const { gl, invalidate } = useThree()
  const scene = useMemo(() => {
    const clone = source.clone(true)
    clone.traverse((object) => {
      if (object instanceof Mesh) { object.castShadow = true; object.receiveShadow = true }
    })
    clone.userData.studioEnvironment = true
    return clone
  }, [source])
  useEffect(() => { gl.shadowMap.needsUpdate = true; invalidate() }, [gl, invalidate, scene, visible])
  return <primitive object={scene} visible={visible} dispose={null} onClick={(event: { point: { x: number; z: number }; stopPropagation(): void }) => {
    const state = useWorkspaceStore.getState()
    if (state.screen !== 'play' || state.gestureActive || state.station) return
    const { x, z } = event.point
    const station = x < -.34 && z > -.12 ? 'catalog' : x > .34 ? 'project' : x < -.34 && z < -.25 ? 'collection' : null
    if (station) { event.stopPropagation(); state.setStation(station) }
  }} />
}
