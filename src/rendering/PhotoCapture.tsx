import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import { PerspectiveCamera } from 'three'
import { registerPhotoCapture } from '../observation/photos'
import { useWorkspaceStore } from '../state/workspace-store'

/** Capture the world alone, reusing the baseline viewpoint for honest comparisons. */
export function PhotoCapture() {
  const { gl, scene, camera, invalidate } = useThree()
  useEffect(() => registerPhotoCapture((baseline) => {
    if (!(camera instanceof PerspectiveCamera)) throw new Error('Switch to Observe before taking a photo.')
    const rect = gl.domElement.getBoundingClientRect()
    const frame = baseline ?? {
      position: camera.position.toArray(), quaternion: camera.quaternion.toArray(),
      fov: camera.fov, aspect: camera.aspect, zoom: camera.zoom,
      width: Math.round(rect.width), height: Math.round(rect.height),
    }
    const viewpoint = new PerspectiveCamera(frame.fov, frame.aspect, camera.near, camera.far)
    viewpoint.position.fromArray(frame.position); viewpoint.quaternion.fromArray(frame.quaternion)
    viewpoint.zoom = frame.zoom; viewpoint.updateProjectionMatrix(); viewpoint.updateMatrixWorld(true)
    const output = document.createElement('canvas')
    output.width = frame.width; output.height = frame.height
    const context = output.getContext('2d')
    if (!context) throw new Error('Photos are unavailable in this browser.')
    try {
      gl.render(scene, viewpoint)
      context.imageSmoothingEnabled = false
      context.drawImage(gl.domElement, 0, 0, output.width, output.height)
      return { image: output.toDataURL('image/png'), frame, elapsedSeconds: useWorkspaceStore.getState().workspace.elapsedSeconds, capturedAt: new Date().toISOString() }
    } finally { gl.render(scene, camera); invalidate() }
  }), [gl, scene, camera, invalidate])
  return null
}
