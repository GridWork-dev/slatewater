import { createStore, get, set } from 'idb-keyval'
import { z } from 'zod'

z.config({ jitless: true })

export interface PhotoFrame {
  position: number[]; quaternion: number[]; fov: number; aspect: number; zoom: number
  width: number; height: number
}
export interface TankPhoto { image: string; frame: PhotoFrame; elapsedSeconds: number; capturedAt: string }
export interface PhotoPair { before: TankPhoto; after?: TankPhoto }
const photo = z.object({
  image: z.string().startsWith('data:image/png;'), elapsedSeconds: z.number().finite().nonnegative(), capturedAt: z.string(),
  frame: z.object({ position: z.array(z.number().finite()).length(3), quaternion: z.array(z.number().finite()).length(4), fov: z.number().min(1).max(179), aspect: z.number().positive().max(20), zoom: z.number().positive().max(20), width: z.number().int().positive().max(8192), height: z.number().int().positive().max(8192) }),
})
const pairSchema = z.object({ before: photo, after: photo.optional() })
let database: ReturnType<typeof createStore> | undefined
const db = () => database ??= createStore('aquascape-photos', 'comparisons')
let capture: ((frame?: PhotoFrame) => TankPhoto) | null = null
export function registerPhotoCapture(callback: typeof capture) { capture = callback; return () => { if (capture === callback) capture = null } }
export function captureTankPhoto(frame?: PhotoFrame): TankPhoto {
  if (!capture) throw new Error('The aquarium is still loading.')
  return capture(frame)
}
export async function loadPhotos(workspaceId: string): Promise<PhotoPair | null> {
  const value = await get<unknown>(workspaceId, db())
  if (value === undefined) return null
  const parsed = pairSchema.safeParse(value)
  if (!parsed.success) throw new Error('Saved photos could not be read.')
  return parsed.data
}
export async function savePhotos(workspaceId: string, photos: PhotoPair) { await set(workspaceId, pairSchema.parse(photos), db()) }
