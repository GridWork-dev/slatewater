import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { loadPhotos, savePhotos, type PhotoPair } from '../src/observation/photos'
import { canManipulateScape, canNavigateTank } from '../src/state/input-permissions'

const validFrame = {
  position: [0.64, 0.51, 0.9],
  quaternion: [0, 0, 0, 1],
  fov: 35,
  aspect: 1.6,
  zoom: 1,
  width: 640,
  height: 400,
}

describe('photo persistence validation', () => {
  it('round-trips valid PNG data URLs and rejects non-PNG image URLs', async () => {
    const id = `photo-test-${crypto.randomUUID()}`
    const valid: PhotoPair = {
      before: {
        image: 'data:image/png;base64,iVBORw0KGgo=',
        frame: validFrame,
        elapsedSeconds: 12,
        capturedAt: '2026-12-29T00:00:00.000Z',
      },
    }
    await savePhotos(id, valid)
    await expect(loadPhotos(id)).resolves.toEqual(valid)

    const badUrl: PhotoPair = {
      before: { ...valid.before, image: 'https://example.invalid/evil.png' },
    }
    await expect(savePhotos(id, badUrl)).rejects.toThrow()
    const jsUrl: PhotoPair = {
      before: { ...valid.before, image: 'javascript:alert(1)' },
    }
    await expect(savePhotos(id, jsUrl)).rejects.toThrow()
  })
})

describe('input permissions', () => {
  it('blocks scape edits and tank navigation while modal stations are open', () => {
    const openEdit = { screen: 'play' as const, interactionMode: 'edit' as const, gestureActive: false, station: null }
    expect(canManipulateScape(openEdit)).toBe(true)
    expect(canNavigateTank(openEdit)).toBe(true)
    expect(canManipulateScape({ ...openEdit, station: 'catalog' })).toBe(true)
    expect(canNavigateTank({ ...openEdit, station: 'catalog' })).toBe(true)

    for (const station of ['settings', 'project', 'collection', 'tanks', 'photos'] as const) {
      expect(canManipulateScape({ ...openEdit, station })).toBe(false)
      expect(canNavigateTank({ ...openEdit, station })).toBe(false)
    }
    expect(canManipulateScape({ ...openEdit, interactionMode: 'observe' })).toBe(false)
    expect(canNavigateTank({ ...openEdit, gestureActive: true })).toBe(false)
  })
})
