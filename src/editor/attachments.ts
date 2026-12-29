import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { ScapeObject, Vec3, Workspace } from '../domain/types'
import { getSubstrateHeight } from './terrain'

export type AttachmentPose = { position: Vec3; rotation: Vec3; scale: Vec3 }

const tuple = (value: Vector3): Vec3 => [value.x, value.y, value.z]
const eulerTuple = (value: Quaternion): Vec3 => {
  const rotation = new Euler().setFromQuaternion(value, 'XYZ')
  return [rotation.x, rotation.y, rotation.z]
}
const completeSupport = (object: ScapeObject) => object.supportId !== undefined && object.supportPosition !== undefined && object.supportRotation !== undefined

/** Object transform in tank space. Position Y is always measured from terrain. */
function groundMatrix(tank: Workspace['tank'], object: ScapeObject) {
  const terrain = getSubstrateHeight(tank, object.position[0], object.position[2])
  return new Matrix4().compose(
    new Vector3(object.position[0], object.position[1] + terrain, object.position[2]),
    new Quaternion().setFromEuler(new Euler(...object.rotation, 'XYZ')),
    new Vector3(...object.scale),
  )
}

function localMatrix(object: ScapeObject) {
  return new Matrix4().compose(
    new Vector3(...object.supportPosition!),
    new Quaternion().setFromEuler(new Euler(...object.supportRotation!, 'XYZ')),
    new Vector3(...object.scale),
  )
}

function matrixFor(tank: Workspace['tank'], object: ScapeObject, overrides: Map<string, ScapeObject>, visiting = new Set<string>()): Matrix4 {
  const source = overrides.get(object.id) ?? object
  if (!completeSupport(source) || visiting.has(source.id)) return groundMatrix(tank, source)
  const parent = overrides.get(source.supportId!) ?? tank.objects.find((candidate) => candidate.id === source.supportId)
  if (!parent) return groundMatrix(tank, source)
  const next = new Set(visiting); next.add(source.id)
  return matrixFor(tank, parent, overrides, next).multiply(localMatrix(source))
}

function poseFromMatrix(matrix: Matrix4): AttachmentPose {
  const position = new Vector3(), rotation = new Quaternion(), scale = new Vector3()
  matrix.decompose(position, rotation, scale)
  return { position: tuple(position), rotation: eulerTuple(rotation), scale: tuple(scale) }
}

function objectFromWorld(tank: Workspace['tank'], object: ScapeObject, world: Matrix4, retainWorldScale = false): ScapeObject {
  const pose = poseFromMatrix(world)
  const terrain = getSubstrateHeight(tank, pose.position[0], pose.position[2])
  return { ...object, position: [pose.position[0], pose.position[1] - terrain, pose.position[2]], rotation: pose.rotation, ...(retainWorldScale ? { scale: pose.scale } : {}) }
}

/** Resolves an object's displayed tank-space pose, including nested supports. */
export function resolveAttachmentPose(tank: Workspace['tank'], object: ScapeObject): AttachmentPose {
  const resolve = (current: ScapeObject, visiting = new Set<string>()): AttachmentPose => {
    if (!completeSupport(current) || visiting.has(current.id)) return poseFromMatrix(groundMatrix(tank, current))
    const parent = tank.objects.find((candidate) => candidate.id === current.supportId)
    if (!parent) return poseFromMatrix(groundMatrix(tank, current))
    const next = new Set(visiting); next.add(current.id)
    const parentPose = resolve(parent, next)
    const parentMatrix = new Matrix4().compose(new Vector3(...parentPose.position), new Quaternion().setFromEuler(new Euler(...parentPose.rotation, 'XYZ')), new Vector3(...parentPose.scale))
    const position = new Vector3(...current.supportPosition!).applyMatrix4(parentMatrix)
    const rotation = new Quaternion().setFromEuler(new Euler(...parentPose.rotation, 'XYZ')).multiply(new Quaternion().setFromEuler(new Euler(...current.supportRotation!, 'XYZ')))
    return { position: tuple(position), rotation: eulerTuple(rotation), scale: [parentPose.scale[0] * current.scale[0], parentPose.scale[1] * current.scale[1], parentPose.scale[2] * current.scale[2]] }
  }
  return resolve(object)
}

/**
 * Records a child under a support without changing its displayed world pose.
 * `supportPosition` is unscaled parent-local meters and `supportRotation` is
 * parent-local XYZ Euler radians; parent scale and full quaternion are applied
 * through Matrix4 inversion rather than component-wise arithmetic.
 */
export function attachToSupport(tank: Workspace['tank'], child: ScapeObject, parent: ScapeObject): ScapeObject {
  if (child.id === parent.id) throw new Error('An object cannot support itself.')
  const childPose = resolveAttachmentPose(tank, child)
  const parentPose = resolveAttachmentPose(tank, parent)
  const parentWorld = new Matrix4().compose(new Vector3(...parentPose.position), new Quaternion().setFromEuler(new Euler(...parentPose.rotation, 'XYZ')), new Vector3(...parentPose.scale))
  const position = new Vector3(...childPose.position).applyMatrix4(parentWorld.invert())
  const rotation = new Quaternion().setFromEuler(new Euler(...parentPose.rotation, 'XYZ')).invert().multiply(new Quaternion().setFromEuler(new Euler(...childPose.rotation, 'XYZ')))
  const localScale: Vec3 = [childPose.scale[0] / parentPose.scale[0], childPose.scale[1] / parentPose.scale[1], childPose.scale[2] / parentPose.scale[2]]
  return { ...child, scale: localScale, supportId: parent.id, supportPosition: tuple(position), supportRotation: eulerTuple(rotation) }
}

/**
 * Computes proposed moved descendants after a parent transform change. The
 * returned entries are only recursive dependents; callers can commit them with
 * `newParent` as one undoable update. Local attachment fields are unchanged.
 */
export function carryAttachments(tank: Workspace['tank'], oldParent: ScapeObject, newParent: ScapeObject): ScapeObject[] {
  if (oldParent.id !== newParent.id) throw new Error('Attachment parent replacement must retain its id.')
  const overrides = new Map([[oldParent.id, newParent]])
  const byId = new Map(tank.objects.map((object) => [object.id, object]))
  const changed: ScapeObject[] = []
  const visit = (parentId: string) => {
    for (const child of tank.objects.filter((object) => object.supportId === parentId && completeSupport(object))) {
      const world = matrixFor(tank, child, overrides)
      const proposed = objectFromWorld(tank, child, world)
      changed.push(proposed); overrides.set(child.id, proposed); visit(child.id)
    }
  }
  if (!byId.has(oldParent.id)) return changed
  visit(oldParent.id)
  return changed
}

/** Removes attachment fields while keeping the displayed transform in tank space. */
export function detachFromSupport(tank: Workspace['tank'], child: ScapeObject): ScapeObject {
  const pose = resolveAttachmentPose(tank, child)
  const terrain = getSubstrateHeight(tank, pose.position[0], pose.position[2])
  const detached: ScapeObject = { ...child, position: [pose.position[0], pose.position[1] - terrain, pose.position[2]], rotation: pose.rotation, scale: pose.scale }
  delete detached.supportId; delete detached.supportPosition; delete detached.supportRotation
  return detached
}

/** Steps an object's displayed scale in the direction of `delta` without crossing [min, max] or reversing. */
export function stepObjectScale(tank: Workspace['tank'], object: ScapeObject, delta: number, min = 0.5, max = 2): Vec3 {
  const current = resolveAttachmentPose(tank, object).scale[0]
  if (current <= 0 || delta === 0) return [...object.scale]
  const next = delta < 0
    ? (current <= min + 1e-9 ? current : Math.max(min, current + delta))
    : (current >= max - 1e-9 ? current : Math.min(max, current + delta))
  if (next === current) return [...object.scale]
  const factor = next / current
  return object.scale.map((value) => value * factor) as Vec3
}
