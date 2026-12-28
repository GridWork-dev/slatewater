import { getAsset } from "../content/catalog";
import { getAssetPlacement, placementBounds } from '../content/asset-placement'
import type { ScapeObject, Workspace } from "../domain/types";
import { getSubstrateHeight } from "./terrain";
import { placementQuery } from './rapier-placement-query'
import { blocksPlacement, isCollisionParticipant } from './collision-policy'
import { detachFromSupport } from './attachments'
import { Euler, Quaternion, Vector3 } from 'three'

const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v));
const growthHeadroom = new WeakMap<Workspace['tank'], WeakMap<ScapeObject, { sway: number; cap: number }>>()

/** Resolve parent-local attachment data before any world-space proxy query. */
function worldCandidate(tank: Workspace['tank'], object: ScapeObject): ScapeObject {
  if (!object.supportId) return object
  const world = detachFromSupport(tank, object)
  // The resolved transform is world-space, but the support identity still
  // tells collision policy which single contact is intentional.
  return { ...world, supportId: object.supportId }
}

/** Transform measured GLB bounds around their authored pivot, including future leaf growth. */
export function objectBounds(object: ScapeObject, reserveGrowth: boolean | number = false, swayZ = 0) {
  const base = placementBounds(object.assetId);
  const growth = typeof reserveGrowth === 'number'
    ? reserveGrowth
    : reserveGrowth && getAsset(object.assetId)?.category === "plant" ? 1.15 : 1;
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  const rotation = new Quaternion().setFromEuler(new Euler(object.rotation[0], object.rotation[1], object.rotation[2] + swayZ, 'XYZ'))
  for (const x of [base.min[0], base.max[0]])
    for (const y of [base.min[1], base.max[1]])
      for (const z of [base.min[2], base.max[2]]) {
        const p = new Vector3(x * object.scale[0] * growth, y * object.scale[1] * growth, z * object.scale[2] * growth).applyQuaternion(rotation);
        [p.x, p.y, p.z].forEach((n, i) => {
          min[i] = Math.min(min[i], n);
          max[i] = Math.max(max[i], n);
        });
      }
  return { min, max };
}

/**
 * Rendering uses the same measured bounds as placement. A swaying mature
 * plant is reduced only as much as needed to remain below the waterline and
 * inside the glass; save transforms are never rewritten.
 */
export function renderedPlantGrowth(tank: Workspace['tank'], object: ScapeObject, requested: number, swayZ = 0) {
  if (getAsset(object.assetId)?.category !== 'plant') return 1
  // Size must not pulse with the current sway angle. Cache a stable cap for
  // the tank/object geometry and check the complete visible sway envelope.
  const sway = Math.max(.013, Math.abs(swayZ))
  let byObject = growthHeadroom.get(tank)
  if (!byObject) { byObject = new WeakMap(); growthHeadroom.set(tank, byObject) }
  const cached = byObject.get(object)
  if (cached?.sway === sway) return Math.min(requested, cached.cap)
  const ground = getSubstrateHeight(tank, object.position[0], object.position[2])
  const fits = (growth: number) => {
    return [-sway, 0, sway].every((angle) => {
      const b = objectBounds(object, growth, angle)
      return object.position[0] + b.min[0] >= -tank.widthM / 2 + .007
        && object.position[0] + b.max[0] <= tank.widthM / 2 - .007
        && object.position[2] + b.min[2] >= -tank.depthM / 2 + .007
        && object.position[2] + b.max[2] <= tank.depthM / 2 - .007
        && object.position[1] + ground + b.max[1] <= tank.heightM * .88
    })
  }
  let low = 0, high = 1.15
  for (let step = 0; step < 18; step++) {
    const middle = (low + high) / 2
    if (fits(middle)) low = middle
    else high = middle
  }
  byObject.set(object, { sway, cap: low })
  return Math.min(requested, low)
}

/** Keep measured extents inside glass. Deliberately never scales an item down to fit. */
export function fitPlacement(
  tank: Workspace["tank"],
  object: ScapeObject,
): ScapeObject {
  object = worldCandidate(tank, object)
  const b = objectBounds(object, true);
  const fish = getAsset(object.assetId)?.category === "fish";
  const terrain = getSubstrateHeight(
    tank,
    object.position[0],
    object.position[2],
  );
  return {
    ...object,
    position: [
      clamp(
        object.position[0],
        -tank.widthM / 2 - b.min[0] + 0.007,
        tank.widthM / 2 - b.max[0] - 0.007,
      ),
      clamp(
        object.position[1],
        fish ? terrain - b.min[1] + 0.015 : 0,
        Math.max(
          0,
          tank.heightM * 0.87 - b.max[1] - (fish ? 0 : terrain),
        ),
      ),
      clamp(
        object.position[2],
        -tank.depthM / 2 - b.min[2] + 0.007,
        tank.depthM / 2 - b.max[2] - 0.007,
      ),
    ],
  };
}

export function placementOverlap(
  tank: Workspace["tank"],
  object: ScapeObject,
): boolean {
  object = worldCandidate(tank, object)
  if (!isCollisionParticipant(object)) return false;
  const rapier = placementQuery.intersects(tank, object, object.id)
  // Callers use validatePlacement, which gates before this can return false.
  if (rapier !== null) return rapier
  const a = objectBounds(object, false);
  const y =
    object.position[1] +
    getSubstrateHeight(tank, object.position[0], object.position[2]);
  return tank.objects.some((other) => {
    if (
      other.id === object.id ||
      !blocksPlacement(object, other)
    )
      return false;
    const b = objectBounds(other, false);
    const oy =
      other.position[1] +
      getSubstrateHeight(tank, other.position[0], other.position[2]);
    return [0, 1, 2].every((i) => {
      const pa = i === 1 ? y : object.position[i],
        pb = i === 1 ? oy : other.position[i];
      // A few millimeters of contact are deliberate, not penetration.
      return (
        Math.min(pa + a.max[i], pb + b.max[i]) -
          Math.max(pa + a.min[i], pb + b.min[i]) >
        0.009
      );
    });
  });
}

export interface PlacementResult { object: ScapeObject; valid: boolean; notice: string }

/** Shared placement validation for create/move/rotate/scale/duplicate. */
export function validatePlacement(tank: Workspace['tank'], object: ScapeObject, ignoreId = object.id): PlacementResult {
  const fitted = fitPlacement(tank, worldCandidate(tank, object))
  const b = objectBounds(fitted, true)
  const impossible = b.max[0] - b.min[0] >= tank.widthM - .014 || b.max[2] - b.min[2] >= tank.depthM - .014 || b.max[1] - b.min[1] >= tank.heightM - .014
  if (impossible) return { object, valid: false, notice: 'This item cannot fit at its current scale.' }
  if (isCollisionParticipant(fitted) && !placementQuery.isReady()) return { object: fitted, valid: false, notice: 'Preparing placement guides…' }
  const overlap = placementOverlap(tank, { ...fitted, id: ignoreId })
  const top = fitted.position[1] + b.max[1] + (getAssetPlacement(fitted.assetId).placementClass === 'school' ? 0 : getSubstrateHeight(tank, fitted.position[0], fitted.position[2]))
  if (top > tank.heightM * .88) return { object: fitted, valid: false, notice: 'Too high for this tank.' }
  if (overlap) return { object: fitted, valid: false, notice: 'That spot overlaps hardscape.' }
  return { object: fitted, valid: true, notice: 'Ready to place.' }
}

/** Substep collision sweep prevents a fast drag from passing through hardscape. */
export function sweepPlacement(tank: Workspace['tank'], from: ScapeObject, desired: ScapeObject): PlacementResult {
  const distance = Math.hypot(desired.position[0] - from.position[0], desired.position[1] - from.position[1], desired.position[2] - from.position[2])
  let last = validatePlacement(tank, from, from.id)
  for (let step = 1, total = Math.max(1, Math.ceil(distance / .012)); step <= total; step++) {
    const t = step / total
    const sample = { ...desired, position: from.position.map((value, axis) => value + (desired.position[axis] - value) * t) as ScapeObject['position'] }
    const result = validatePlacement(tank, sample, from.id)
    if (!result.valid) return { ...last, notice: result.notice }
    last = result
  }
  return validatePlacement(tank, desired, from.id)
}

/** Synchronous authored-proxy query seam; mirrors the collider set passed to Rapier once its async WASM runtime is ready. */
export const authoredColliderQuery = { intersects: (tank: Workspace['tank'], object: ScapeObject, ignoreId?: string) => placementOverlap(tank, { ...object, id: ignoreId ?? object.id }) }
