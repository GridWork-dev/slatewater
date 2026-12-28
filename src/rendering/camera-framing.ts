import { Vector3 } from 'three'
import type { BuildView } from '../state/render-settings'

export type CameraFrame = { position: Vector3; target: Vector3; zoom: number }
/** Fit a perspective observation view around the aquarium, leaving space for the HUD. */
export function fitObserveFrame(front: boolean, tank: { widthM: number; heightM: number; depthM: number }, width: number, height: number): CameraFrame {
  const backward = (front ? new Vector3(0, .025, 1) : new Vector3(.62, .3, .9)).normalize()
  const right = new Vector3(0, 1, 0).cross(backward).normalize()
  const up = backward.clone().cross(right).normalize()
  const tangent = Math.tan(35 * Math.PI / 360)
  let distance = .64
  for (const x of [-tank.widthM / 2, tank.widthM / 2])
    for (const y of [-tank.heightM / 2, tank.heightM / 2])
      for (const z of [-tank.depthM / 2, tank.depthM / 2]) {
        const point = new Vector3(x, y, z)
        distance = Math.max(distance, point.dot(backward) + Math.abs(point.dot(up)) / (tangent * .7), point.dot(backward) + Math.abs(point.dot(right)) / (tangent * width / Math.max(1, height) * .88))
      }
  const target = new Vector3(0, tank.heightM / 2, 0)
  return { position: target.clone().addScaledVector(backward, distance), target, zoom: 1 }
}
const directions: Record<BuildView, Vector3> = {
  angled: new Vector3(.76, .57, .92), top: new Vector3(0, 1.2, .0001),
  front: new Vector3(0, 0, 1.2), side: new Vector3(1.2, 0, 0),
}

/** Frame the full tank in the usable DOM viewport, with screen-space margins. */
export function fitBuildFrame(view: BuildView, tank: { widthM: number; heightM: number; depthM: number }, width: number, height: number, uiScale: number, shelf: boolean): CameraFrame {
  const unit = 16 * uiScale
  const left = shelf ? 22 * unit : unit
  const rightMargin = unit
  const top = 9 * unit
  const bottom = 10 * unit
  const usableWidth = Math.max(width * .25, width - left - rightMargin)
  const usableHeight = Math.max(height * .3, height - top - bottom)
  const backward = directions[view].clone().normalize()
  const right = new Vector3(0, 1, 0).cross(backward).normalize()
  const up = backward.clone().cross(right).normalize()
  const extent = (axis: Vector3) => Math.abs(axis.x) * tank.widthM + Math.abs(axis.y) * tank.heightM + Math.abs(axis.z) * tank.depthM
  const zoom = Math.min(.96 * width / height * usableWidth / width / (extent(right) * 1.12), .96 * usableHeight / height / (extent(up) * 1.12), 2.4)
  const worldPerPixel = .96 / (height * zoom)
  const target = new Vector3(0, tank.heightM / 2, 0)
    .addScaledVector(right, -(left - rightMargin) / 2 * worldPerPixel)
    .addScaledVector(up, (top - bottom) / 2 * worldPerPixel)
  return { position: target.clone().add(directions[view]), target, zoom }
}
