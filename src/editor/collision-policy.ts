import { getAssetPlacement, type PlacementClass } from '../content/asset-placement'
import type { ScapeObject } from '../domain/types'

/**
 * Collision proxies describe the parts that need physical clearance.  Plant
 * leaves remain visual-only; rooted crowns and attachment rhizomes are the
 * authored proxies that participate here.
 */
export function isCollisionParticipant(object: ScapeObject) {
  return getAssetPlacement(object.assetId).placementClass !== 'school'
}

export function blocksPlacement(candidate: ScapeObject, other: ScapeObject) {
  const candidateClass: PlacementClass = getAssetPlacement(candidate.assetId).placementClass
  const otherClass: PlacementClass = getAssetPlacement(other.assetId).placementClass
  if (candidateClass === 'school' || otherClass === 'school') return false
  // A support is deliberately in contact with its attached epiphyte. Every
  // other solid still needs clearance from its authored attachment proxy.
  if (candidate.supportId === other.id || other.supportId === candidate.id) return false
  if (candidateClass === 'solid') return true
  return otherClass === 'solid'
}
