export type WorkspaceMode = 'studio' | 'sandbox'
export type CareMode = 'relaxed' | 'aquarist'
export type Theme = 'light' | 'dark'
export type Vec3 = [number, number, number]
export type SubstrateMaterial = 'sand' | 'gravel' | 'soil'

/** A compact heightfield. Values are absolute meters, in z-row/x-column order. */
export interface Substrate {
  material: SubstrateMaterial
  columns: number
  rows: number
  heights: number[]
}

export interface ScapeObject {
  id: string
  assetId: string
  position: Vec3
  rotation: Vec3
  scale: Vec3
  /** Tank elapsed time when the object was placed. This is not wall-clock time. */
  plantedAt: number
  /** Optional parent hardscape for epiphytes. Stored in parent-local coordinates. */
  supportId?: string
  supportPosition?: Vec3
  supportRotation?: Vec3
}

export interface TankCare {
  health: number
  status: 'healthy' | 'stressed' | 'sick' | 'lost'
  lastTendedAt: number
}

export interface CommissionProgress {
  completed: boolean
  bonus: boolean
}

/** Saveable data only. Keep renderer objects and transient UI state elsewhere. */
export interface Workspace {
  version: 3
  id: string
  name: string
  mode: WorkspaceMode
  careMode: CareMode
  tank: {
    widthM: number
    heightM: number
    depthM: number
    substrate: Substrate
    objects: ScapeObject[]
  }
  environment: { roomId: string; backingId: string }
  elapsedSeconds: number
  care: TankCare
  commission: CommissionProgress
  updatedAt: string
}

export interface ProfilePortfolioEntry {
  workspaceId: string
  name: string
  completedAt: string
  bonus: boolean
}

/** Global progression lives separately from workspace documents. */
export interface Profile {
  version: 1
  unlockedAssetIds: string[]
  portfolio: ProfilePortfolioEntry[]
}

export interface SavedWorkspaceSummary {
  id: string
  name: string
  mode: WorkspaceMode
  updatedAt: string
}
