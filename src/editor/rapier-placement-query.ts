import type * as Rapier from '@dimforge/rapier3d-compat'
import { Euler, Quaternion, Vector3 } from 'three'
import { getAssetPlacement } from '../content/asset-placement'
import type { ScapeObject, Vec3, Workspace } from '../domain/types'
import { getSubstrateHeight } from './terrain'
import { blocksPlacement, isCollisionParticipant } from './collision-policy'
import { detachFromSupport } from './attachments'

type Entry = { id: string; colliders: Rapier.Collider[] }
let RAPIER: typeof import('@dimforge/rapier3d-compat') | null = null
const up = new Vector3(0, 1, 0)

/** Query-only fixed colliders; the query pipeline is updated without stepping dynamics. */
export class RapierPlacementQuery {
  private world: Rapier.World | null = null
  private key = ''
  private entries: Entry[] = []
  private heights: number[] | null = null
  private owners = new Map<number, string>()
  private pending: Promise<this> | null = null

  ready(): Promise<this> {
    if (this.world) return Promise.resolve(this)
    this.pending ??= import('@dimforge/rapier3d-compat').then(async (module) => { const api = module.default as unknown as typeof import('@dimforge/rapier3d-compat'); RAPIER = api; await api.init(); this.world = new api.World({ x: 0, y: 0, z: 0 }); return this })
    return this.pending
  }
  isReady() { return this.world !== null }
  sync(tank: Workspace['tank']) {
    if (!this.world) return false
    const key = tank.objects.map((object) => `${object.id}:${object.position.join(',')}:${object.rotation.join(',')}:${object.scale.join(',')}`).join('|')
    if (this.key === key && this.heights === tank.substrate.heights) return true
    this.clearWorld(); this.key = key
    this.heights = tank.substrate.heights
    this.entries = tank.objects.filter(isCollisionParticipant).map((object) => {
      const world = object.supportId ? detachFromSupport(tank, object) : object
      return { id: object.id, colliders: this.create(this.grounded(tank, world)) }
    })
    this.owners = new Map(this.entries.flatMap((entry) => entry.colliders.map((collider) => [collider.handle, entry.id] as const)))
    this.world!.updateSceneQueries()
    return true
  }
  intersects(tank: Workspace['tank'], object: ScapeObject, ignoreId = object.id) {
    if (!this.world || !this.sync(tank)) return null
    return this.shapes(this.grounded(tank, object)).some(({ shape, center, orientation }) => {
      let hit = false
      this.world!.intersectionsWithShape(center, orientation, shape, (collider) => {
        const owner = this.owners.get(collider.handle)
        const target = owner ? tank.objects.find((item) => item.id === owner) : undefined
        if (owner !== ignoreId && target && blocksPlacement(object, target)) { hit = true; return false }
        return true
      })
      return hit
    })
  }
  private grounded(tank: Workspace['tank'], object: ScapeObject): ScapeObject {
    if (getAssetPlacement(object.assetId).placementClass === 'school') return object
    return { ...object, position: [object.position[0], object.position[1] + getSubstrateHeight(tank, object.position[0], object.position[2]), object.position[2]] }
  }
  private create(object: ScapeObject) {
    if (!this.world) return []
    const rotation = new Quaternion().setFromEuler(new Euler(object.rotation[0], object.rotation[1], object.rotation[2], 'XYZ'))
    const transform = (point: Vec3) => new Vector3(point[0] * object.scale[0], point[1] * object.scale[1], point[2] * object.scale[2]).applyQuaternion(rotation).add(new Vector3(...object.position))
    return getAssetPlacement(object.assetId).colliders.map((proxy) => {
      const api = RAPIER!; let desc: Rapier.ColliderDesc; let center: Vector3; let orientation = rotation.clone()
      if (proxy.type === 'sphere') { desc = api.ColliderDesc.ball(proxy.radius * Math.max(...object.scale)); center = transform(proxy.center) }
      else if (proxy.type === 'box') { desc = api.ColliderDesc.cuboid(proxy.halfExtents[0] * object.scale[0], proxy.halfExtents[1] * object.scale[1], proxy.halfExtents[2] * object.scale[2]); center = transform(proxy.center) }
      else {
        const start = transform(proxy.start), end = transform(proxy.end), axis = end.clone().sub(start), halfHeight = axis.length() / 2
        center = start.clone().add(end).multiplyScalar(.5)
        if (halfHeight > 1e-6) orientation = new Quaternion().setFromUnitVectors(up, axis.normalize())
        desc = api.ColliderDesc.capsule(halfHeight, proxy.radius * Math.max(...object.scale))
      }
      return this.world!.createCollider(desc.setTranslation(center.x, center.y, center.z).setRotation({ x: orientation.x, y: orientation.y, z: orientation.z, w: orientation.w }))
    })
  }
  private shapes(object: ScapeObject) {
    const rotation = new Quaternion().setFromEuler(new Euler(object.rotation[0], object.rotation[1], object.rotation[2], 'XYZ'))
    const transform = (point: Vec3) => new Vector3(point[0] * object.scale[0], point[1] * object.scale[1], point[2] * object.scale[2]).applyQuaternion(rotation).add(new Vector3(...object.position))
    return getAssetPlacement(object.assetId).colliders.map((proxy) => {
      const api = RAPIER!; if (proxy.type === 'sphere') return { shape: new api.Ball(proxy.radius * Math.max(...object.scale)), center: transform(proxy.center), orientation: rotation }
      if (proxy.type === 'box') return { shape: new api.Cuboid(proxy.halfExtents[0] * object.scale[0], proxy.halfExtents[1] * object.scale[1], proxy.halfExtents[2] * object.scale[2]), center: transform(proxy.center), orientation: rotation }
      const start = transform(proxy.start), end = transform(proxy.end), axis = end.clone().sub(start), halfHeight = axis.length() / 2
      const orientation = halfHeight > 1e-6 ? new Quaternion().setFromUnitVectors(up, axis.normalize()) : rotation
      return { shape: new api.Capsule(halfHeight, proxy.radius * Math.max(...object.scale)), center: start.add(end).multiplyScalar(.5), orientation }
    })
  }
  private clearWorld() { if (!this.world || !RAPIER) return; this.world.free(); this.world = new RAPIER.World({ x: 0, y: 0, z: 0 }); this.entries = [] }
  dispose() { this.world?.free(); this.world = null; this.entries = []; this.owners.clear(); this.heights = null; this.key = ''; this.pending = null }
}

/** One application-scoped init guard. Rendering can await it before enabling editor pointers. */
export const placementQuery = new RapierPlacementQuery()
