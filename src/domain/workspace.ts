import { z } from 'zod'
import type { Profile, ScapeObject, Substrate, Vec3, Workspace, WorkspaceMode } from './types'

z.config({ jitless: true })

const MAX_NAME_LENGTH = 100
const MAX_IDENTIFIER_LENGTH = 200
const MAX_VECTOR_COMPONENT = 10_000
export const MAX_TANK_OBJECTS = 80
export const SUBSTRATE_COLUMNS = 33
export const SUBSTRATE_ROWS = 25
export const MIN_SUBSTRATE_HEIGHT = 0.012
export const DEFAULT_SUBSTRATE_HEIGHT = 0.026
export const MAX_SUBSTRATE_HEIGHT = 0.10
const identifierSchema = z.string().min(1).max(MAX_IDENTIFIER_LENGTH)
const vectorSchema = z.tuple([z.number().finite().min(-MAX_VECTOR_COMPONENT).max(MAX_VECTOR_COMPONENT), z.number().finite().min(-MAX_VECTOR_COMPONENT).max(MAX_VECTOR_COMPONENT), z.number().finite().min(-MAX_VECTOR_COMPONENT).max(MAX_VECTOR_COMPONENT)])
const objectSchema = z.object({ id: identifierSchema, assetId: identifierSchema, position: vectorSchema, rotation: vectorSchema, scale: vectorSchema, plantedAt: z.number().finite().nonnegative(), supportId: identifierSchema.optional(), supportPosition: vectorSchema.optional(), supportRotation: vectorSchema.optional() }).strict()

const substrateSchema = z.object({
  material: z.enum(['sand', 'gravel', 'soil']),
  columns: z.literal(SUBSTRATE_COLUMNS), rows: z.literal(SUBSTRATE_ROWS),
  heights: z.array(z.number().finite().min(MIN_SUBSTRATE_HEIGHT).max(MAX_SUBSTRATE_HEIGHT)).length(SUBSTRATE_COLUMNS * SUBSTRATE_ROWS),
}).strict()
const workspaceSchema = z.object({
  version: z.literal(3), id: identifierSchema,
  name: z.string().min(1).max(MAX_NAME_LENGTH).refine((name) => name.trim().length > 0, 'Workspace name cannot be blank'),
  mode: z.enum(['studio', 'sandbox']), careMode: z.enum(['relaxed', 'aquarist']),
  tank: z.object({ widthM: z.number().finite().positive().max(10), heightM: z.number().finite().positive().max(10), depthM: z.number().finite().positive().max(10), substrate: substrateSchema, objects: z.array(objectSchema).max(MAX_TANK_OBJECTS) }).strict(),
  environment: z.object({ roomId: identifierSchema, backingId: identifierSchema }).strict(), elapsedSeconds: z.number().finite().nonnegative(),
  care: z.object({ health: z.number().finite().min(0).max(100), status: z.enum(['healthy', 'stressed', 'sick', 'lost']), lastTendedAt: z.number().finite().nonnegative() }).strict(),
  commission: z.object({ completed: z.boolean(), bonus: z.boolean() }).strict(), updatedAt: z.string().datetime({ offset: true }),
}).strict().superRefine((workspace, context) => {
  if (workspace.tank.substrate.heights.some((height) => height > workspace.tank.heightM - 0.01)) context.addIssue({ code: 'custom', path: ['tank', 'substrate', 'heights'], message: 'Substrate must leave safe clearance below the tank rim.' })
  const xLimit = workspace.tank.widthM / 2
  const zLimit = workspace.tank.depthM / 2
  const ids = new Set<string>()
  for (const [index, object] of workspace.tank.objects.entries()) {
    if (ids.has(object.id)) context.addIssue({ code: 'custom', path: ['tank', 'objects', index, 'id'], message: 'Object ids must be unique.' })
    ids.add(object.id)
    if (Math.abs(object.position[0]) > xLimit || Math.abs(object.position[2]) > zLimit) context.addIssue({ code: 'custom', path: ['tank', 'objects', index, 'position'], message: 'Object position is outside tank bounds.' })
    if (object.position[1] < 0 || object.position[1] > workspace.tank.heightM) context.addIssue({ code: 'custom', path: ['tank', 'objects', index, 'position', 1], message: 'Object height is outside tank bounds.' })
    if (object.scale.some((value) => value <= 0 || value > 4)) context.addIssue({ code: 'custom', path: ['tank', 'objects', index, 'scale'], message: 'Object scale is outside allowed bounds.' })
    const attachmentCount = [object.supportId, object.supportPosition, object.supportRotation].filter((value) => value !== undefined).length
    if (attachmentCount !== 0 && attachmentCount !== 3) context.addIssue({ code: 'custom', path: ['tank', 'objects', index], message: 'Attachment fields must be provided together.' })
    if (object.supportId === object.id) context.addIssue({ code: 'custom', path: ['tank', 'objects', index, 'supportId'], message: 'An object cannot support itself.' })
    if (object.supportId && !workspace.tank.objects.some((candidate) => candidate.id === object.supportId)) context.addIssue({ code: 'custom', path: ['tank', 'objects', index, 'supportId'], message: 'Attachment support does not exist.' })
  }
  for (const object of workspace.tank.objects) {
    const visited = new Set<string>([object.id]); let parent = object.supportId
    while (parent) { if (visited.has(parent)) { context.addIssue({ code: 'custom', path: ['tank', 'objects'], message: 'Attachment supports cannot form a cycle.' }); break }; visited.add(parent); parent = workspace.tank.objects.find((candidate) => candidate.id === parent)?.supportId }
  }
})

const v2Schema = z.object({
  version: z.literal(2), id: identifierSchema,
  name: z.string().min(1).max(MAX_NAME_LENGTH), mode: z.enum(['studio', 'sandbox']), careMode: z.enum(['relaxed', 'aquarist']),
  tank: z.object({ widthM: z.number().finite().positive().max(10), heightM: z.number().finite().positive().max(10), depthM: z.number().finite().positive().max(10), objects: z.array(objectSchema).max(MAX_TANK_OBJECTS) }).strict(),
  environment: z.object({ roomId: identifierSchema, backingId: identifierSchema }).strict(), elapsedSeconds: z.number().finite().nonnegative(),
  care: z.object({ health: z.number().finite().min(0).max(100), status: z.enum(['healthy', 'stressed', 'sick', 'lost']), lastTendedAt: z.number().finite().nonnegative() }).strict(),
  commission: z.object({ completed: z.boolean(), bonus: z.boolean() }).strict(), updatedAt: z.string().datetime({ offset: true }),
}).strict()

const v1Schema = z.object({
  version: z.literal(1), id: identifierSchema, name: z.string().min(1).max(MAX_NAME_LENGTH), mode: z.enum(['studio', 'sandbox']), careMode: z.enum(['relaxed', 'aquarist']),
  tank: z.object({ widthM: z.number().finite().positive().max(10), heightM: z.number().finite().positive().max(10), depthM: z.number().finite().positive().max(10), objects: z.array(z.object({ id: identifierSchema, assetId: identifierSchema, position: vectorSchema, rotation: vectorSchema, scale: vectorSchema }).strict()).max(MAX_TANK_OBJECTS) }).strict(),
  environment: z.object({ roomId: identifierSchema, backingId: identifierSchema }).strict(), elapsedSeconds: z.number().finite().nonnegative(), updatedAt: z.string().datetime({ offset: true }),
}).strict()
const profileSchema = z.object({ version: z.literal(1), unlockedAssetIds: z.array(identifierSchema), portfolio: z.array(z.object({ workspaceId: identifierSchema, name: z.string().min(1).max(MAX_NAME_LENGTH), completedAt: z.string().datetime({ offset: true }), bonus: z.boolean() }).strict()) }).strict()

function createId(): string {
  const randomUUID = globalThis.crypto?.randomUUID
  if (!randomUUID) throw new Error('Workspace creation requires crypto.randomUUID().')
  return randomUUID.call(globalThis.crypto)
}
function starterObject(assetId: string, position: Vec3): ScapeObject {
  return { id: createId(), assetId, position, rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 }
}
export function defaultSubstrate(): Substrate {
  return { material: 'sand', columns: SUBSTRATE_COLUMNS, rows: SUBSTRATE_ROWS, heights: Array(SUBSTRATE_COLUMNS * SUBSTRATE_ROWS).fill(DEFAULT_SUBSTRATE_HEIGHT) }
}

/** Creates an unsaved workspace with an attractive but incomplete client brief. */
export function createWorkspace(mode: WorkspaceMode = 'studio'): Workspace {
  return {
    version: 3, id: createId(), name: mode === 'sandbox' ? 'Sandbox tank' : 'Untitled tank', mode, careMode: 'relaxed',
    tank: { widthM: 0.6, heightM: 0.32, depthM: 0.3, substrate: defaultSubstrate(), objects: [
      starterObject('river-stone', [-0.15, 0, -0.02]), starterObject('driftwood', [0.07, 0, -0.04]),
      starterObject('anubias', [-0.09, 0, 0.07]), starterObject('anubias', [0.12, 0, 0.04]), starterObject('neon-tetra', [0.02, 0.18, 0.02]),
    ] }, environment: { roomId: 'studio', backingId: 'neutral' }, elapsedSeconds: 0,
    care: { health: 100, status: 'healthy', lastTendedAt: 0 }, commission: { completed: false, bonus: false }, updatedAt: new Date().toISOString(),
  }
}
export function createProfile(): Profile { return { version: 1, unlockedAssetIds: ['anubias', 'cryptocoryne', 'river-stone', 'slate-stone', 'driftwood', 'neon-tetra'], portfolio: [] } }
export function migrateWorkspaceV1(input: unknown): Workspace {
  const legacy = v1Schema.parse(input)
  return { ...legacy, version: 3, tank: { ...legacy.tank, substrate: defaultSubstrate(), objects: legacy.tank.objects.map((object) => ({ ...object, plantedAt: legacy.elapsedSeconds })) }, care: { health: 100, status: 'healthy', lastTendedAt: legacy.elapsedSeconds }, commission: { completed: false, bonus: false } }
}
export function migrateWorkspaceV2(input: unknown): Workspace {
  const legacy = v2Schema.parse(input)
  return { ...legacy, version: 3, tank: { ...legacy.tank, substrate: defaultSubstrate() } }
}
/** Migrates known pre-release saves and rejects all future versions. */
export function parseWorkspace(input: unknown): Workspace {
  if (typeof input !== 'object' || input === null || !('version' in input)) return workspaceSchema.parse(input) as Workspace
  const version = (input as { version?: unknown }).version
  if (version === 1) return workspaceSchema.parse(migrateWorkspaceV1(input)) as Workspace
  if (version === 2) return workspaceSchema.parse(migrateWorkspaceV2(input)) as Workspace
  if (version !== 3) throw new Error(`Unsupported workspace version: ${String(version)}.`)
  return workspaceSchema.parse(input) as Workspace
}
export function parseProfile(input: unknown): Profile { return profileSchema.parse(input) as Profile }
