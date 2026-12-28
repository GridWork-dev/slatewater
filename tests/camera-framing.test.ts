import { describe, expect, it } from 'vitest'
import { OrthographicCamera, Vector3 } from 'three'
import { fitBuildFrame } from '../src/rendering/camera-framing'

describe('building camera framing', () => {
  for (const [width, height, scale] of [[1440,900,1.15],[1024,768,1.3]]) {
    it(`keeps all tank corners clear of the shelf at ${width} / ${scale}`, () => {
      const tank = { widthM:.6,heightM:.36,depthM:.3 }
      for (const view of ['angled','top','front','side'] as const) {
        const frame = fitBuildFrame(view,tank,width,height,scale,true)
        const camera = new OrthographicCamera(-.48*width/height,.48*width/height,.48,-.48,.01,15)
        camera.position.copy(frame.position);camera.zoom=frame.zoom;camera.lookAt(frame.target);camera.updateProjectionMatrix();camera.updateMatrixWorld(true)
        for (const x of [-.3,.3]) for (const y of [0,.36]) for (const z of [-.15,.15]) {
          const p = new Vector3(x,y,z).project(camera)
          const sx=(p.x+1)*width/2, sy=(1-p.y)*height/2
          expect(sx).toBeGreaterThan(22*16*scale)
          expect(sx).toBeLessThan(width-16*scale)
          expect(sy).toBeGreaterThan(9*16*scale)
          expect(sy).toBeLessThan(height-10*16*scale)
        }
      }
    })
  }
})
