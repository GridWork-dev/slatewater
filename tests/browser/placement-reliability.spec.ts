import { expect, test } from '@playwright/test'
import type { AquascapeQA } from '../../src/dev/qa-harness'

declare global { interface Window { __aquascapeQA: AquascapeQA } }

async function readyEditor(page: import('@playwright/test').Page) {
  await page.goto('/?qa')
  await page.waitForFunction(() => Boolean(window.__aquascapeQA))
  await page.evaluate(async () => {
    const qa = window.__aquascapeQA
    await qa.ready()
    qa.store.setState({ screen: 'play', interactionMode: 'edit', station: null, manualPaused: true, sessionStarted: true, pageVisible: true, editorTool: 'select' })
    qa.settings.getState().setBuildView('top')
    qa.settings.getState().resetCamera()
  })
  await page.waitForTimeout(500)
}

async function pointForObject(page: import('@playwright/test').Page, id: string) {
  return page.evaluate((id) => {
    const renderer = window.__aquascapeQA.renderer()
    renderer.scene.updateMatrixWorld(true)
    let mesh: any
    renderer.scene.traverse((node: any) => {
      if (node.userData.scapeId === id) node.traverse((child: any) => { if (!mesh && child.isMesh) mesh = child })
    })
    if (!mesh) throw new Error(`Missing mesh for ${id}`)
    mesh.geometry.computeBoundingBox()
    const world = mesh.geometry.boundingBox.getCenter(renderer.camera.position.clone()).applyMatrix4(mesh.matrixWorld).project(renderer.camera)
    const rect = renderer.gl.domElement.getBoundingClientRect()
    return { x: rect.x + (world.x + 1) * rect.width / 2, y: rect.y + (1 - world.y) * rect.height / 2 }
  }, id)
}

async function pointForWorld(page: import('@playwright/test').Page, point: [number, number, number]) {
  return page.evaluate((point) => {
    const renderer = window.__aquascapeQA.renderer()
    const projected = renderer.camera.position.clone().set(...point).project(renderer.camera)
    const rect = renderer.gl.domElement.getBoundingClientRect()
    return { x: rect.x + (projected.x + 1) * rect.width / 2, y: rect.y + (1 - projected.y) * rect.height / 2 }
  }, point)
}

test('pointer drag previews a rooted collision but cannot release it into hardscape', async ({ page }) => {
  await readyEditor(page)
  await page.evaluate(() => {
    const qa = window.__aquascapeQA
    const workspace = qa.fixture('starter')
    const item = (id: string, assetId: string, position: [number, number, number], size = 1) => ({ id, assetId, position, rotation: [0, 0, 0] as [number, number, number], scale: [size, size, size] as [number, number, number], plantedAt: 0 })
    workspace.tank.objects = [item('root', 'cryptocoryne', [-.16, 0, 0]), item('stone', 'river-stone', [0, 0, 0])]
    qa.store.getState().replaceWorkspace(workspace)
    qa.store.setState({ screen: 'play', interactionMode: 'edit', station: null, manualPaused: true, sessionStarted: true })
  })
  await page.waitForTimeout(350)
  const start = await pointForObject(page, 'root')
  const target = await pointForWorld(page, [0, .03, 0])
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(target.x, target.y, { steps: 12 })
  await expect.poll(() => page.evaluate(() => window.__aquascapeQA.draft.get().object?.id)).toBe('root')
  await expect.poll(() => page.locator('[role="status"]').textContent()).toContain('overlaps hardscape')
  const beforeRelease = await page.evaluate(() => structuredClone(window.__aquascapeQA.store.getState().workspace.tank.objects))
  await page.mouse.up()
  await expect.poll(() => page.evaluate(() => window.__aquascapeQA.draft.get().object)).toBeNull()
  expect(await page.evaluate(() => window.__aquascapeQA.store.getState().workspace.tank.objects)).toEqual(beforeRelease)
})

test('pointer placement preserves chosen attachment contact, preview parity, and a one-step undo', async ({ page }) => {
  await readyEditor(page)
  await page.evaluate(() => {
    const qa = window.__aquascapeQA
    const workspace = qa.fixture('starter')
    const item = (id: string, assetId: string, position: [number, number, number], size = 1) => ({ id, assetId, position, rotation: [0, 0, 0] as [number, number, number], scale: [size, size, size] as [number, number, number], plantedAt: 0 })
    workspace.tank.objects = [item('support', 'river-stone', [0, 0, 0], 1.5)]
    qa.store.getState().replaceWorkspace(workspace)
    qa.store.setState({ screen: 'play', interactionMode: 'edit', station: null, manualPaused: true, sessionStarted: true })
    qa.store.getState().setPlacementAssetId('anubias')
  })
  await page.waitForTimeout(350)
  const support = await pointForWorld(page, [0, .05, 0])
  await page.mouse.move(support.x, support.y)
  await expect.poll(() => page.evaluate(() => window.__aquascapeQA.draft.get().object)).toBeNull()
  await expect.poll(() => page.evaluate(() => {
    const renderer = window.__aquascapeQA.renderer(); renderer.scene.updateMatrixWorld(true)
    let preview: number[] | undefined
    renderer.scene.traverse((node: any) => { if (node.userData.scapeId === '__preview') preview = node.getWorldPosition(renderer.camera.position.clone()).toArray() })
    return preview
  })).not.toBeUndefined()
  const preview = await page.evaluate(() => {
    const renderer = window.__aquascapeQA.renderer(); renderer.scene.updateMatrixWorld(true)
    let position: number[] = []
    renderer.scene.traverse((node: any) => { if (node.userData.scapeId === '__preview') position = node.getWorldPosition(renderer.camera.position.clone()).toArray() })
    return position
  })
  await page.mouse.click(support.x, support.y)
  await expect.poll(() => page.evaluate(() => window.__aquascapeQA.store.getState().workspace.tank.objects.find((object) => object.assetId === 'anubias'))).not.toBeUndefined()
  const parity = await page.evaluate((preview) => {
    const qa = window.__aquascapeQA, plant = qa.store.getState().workspace.tank.objects.find((object) => object.assetId === 'anubias')!
    const renderer = qa.renderer(); renderer.scene.updateMatrixWorld(true)
    let world: number[] = []
    renderer.scene.traverse((node: any) => { if (node.userData.scapeId === plant.id) world = node.getWorldPosition(renderer.camera.position.clone()).toArray() })
    return { supportId: plant.supportId, same: world.every((value, index) => Math.abs(value - preview[index]) < 1e-5), undo: qa.store.getState().canUndo }
  }, preview)
  expect(parity).toEqual({ supportId: 'support', same: true, undo: true })
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => page.evaluate(() => window.__aquascapeQA.store.getState().workspace.tank.objects)).toHaveLength(1)

  // A different nearby solid cannot become an unvalidated second contact.
  await page.evaluate(() => {
    const qa = window.__aquascapeQA
    const workspace = qa.fixture('starter')
    const item = (id: string, assetId: string, position: [number, number, number], size = 1) => ({ id, assetId, position, rotation: [0, 0, 0] as [number, number, number], scale: [size, size, size] as [number, number, number], plantedAt: 0 })
    workspace.tank.objects = [item('support', 'river-stone', [0, 0, 0], .7), item('other', 'river-stone', [.07, .03, 0], .7)]
    qa.store.getState().replaceWorkspace(workspace)
    qa.store.setState({ screen: 'play', interactionMode: 'edit', station: null, manualPaused: true, sessionStarted: true })
    qa.store.getState().setPlacementAssetId('anubias')
  })
  await page.waitForTimeout(250)
  const tightSupport = await pointForWorld(page, [0, .035, 0])
  await page.mouse.move(tightSupport.x, tightSupport.y)
  await page.mouse.click(tightSupport.x, tightSupport.y)
  await expect.poll(() => page.evaluate(() => window.__aquascapeQA.store.getState().workspace.tank.objects.filter((object) => object.assetId === 'anubias').length)).toBe(0)
})

test('legacy mature plant rendering stays inside the tank without rewriting its saved transform', async ({ page }) => {
  await readyEditor(page)
  await page.evaluate(() => {
    const qa = window.__aquascapeQA
    const workspace = qa.fixture('starter')
    const item = (id: string, assetId: string, position: [number, number, number], size = 1) => ({ id, assetId, position, rotation: [0, 0, 0] as [number, number, number], scale: [size, size, size] as [number, number, number], plantedAt: 0 })
    workspace.tank.objects = [item('legacy', 'vallisneria', [0, .08, 0])]
    qa.store.getState().replaceWorkspace(workspace)
    qa.store.setState({ screen: 'play', interactionMode: 'observe', station: null, manualPaused: true, sessionStarted: true })
  })
  await expect.poll(() => page.evaluate(() => {
    const qa = window.__aquascapeQA, renderer = qa.renderer(); renderer.scene.updateMatrixWorld(true)
    let group: any
    renderer.scene.traverse((node: any) => { if (node.userData.scapeId === 'legacy') group = node })
    if (!group) return null
    return { scale: group.scale.toArray(), position: qa.store.getState().workspace.tank.objects[0].position, top: group.getWorldPosition(renderer.camera.position.clone()).y }
  })).not.toBeNull()
  const result = await page.evaluate(() => {
    const qa = window.__aquascapeQA, renderer = qa.renderer(); renderer.scene.updateMatrixWorld(true)
    let group: any
    renderer.scene.traverse((node: any) => { if (node.userData.scapeId === 'legacy') group = node })
    let top = -Infinity
    group.traverse((mesh: any) => {
      if (!mesh.isMesh) return
      mesh.geometry.computeBoundingBox()
      const { min, max } = mesh.geometry.boundingBox
      for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z])
        top = Math.max(top, mesh.position.clone().set(x, y, z).applyMatrix4(mesh.matrixWorld).y)
    })
    const tank = qa.store.getState().workspace.tank
    return { saved: qa.store.getState().workspace.tank.objects[0].position, top, limit: tank.heightM * .88, scale: group.scale.x }
  })
  expect(result.saved).toEqual([0, .08, 0])
  expect(result.top).toBeLessThanOrEqual(result.limit + 1e-4)
  expect(result.scale).toBeLessThan(1.15)
})

test('Scale buttons shrink and grow an attached plant on a scaled support', async ({ page }) => {
  await readyEditor(page)
  await page.evaluate(() => {
    const qa = window.__aquascapeQA
    const workspace = qa.fixture('starter')
    const item = (id: string, assetId: string, position: [number, number, number], size = 1) => ({ id, assetId, position, rotation: [0, 0, 0] as [number, number, number], scale: [size, size, size] as [number, number, number], plantedAt: 0 })
    workspace.tank.objects = [item('support', 'river-stone', [0, 0, 0], 2), item('plant', 'anubias', [0, .1, 0], .8)]
    qa.store.getState().replaceWorkspace(workspace)
    qa.store.getState().attachObject('plant', 'support')
    qa.store.getState().selectObject('plant')
    qa.store.setState({ screen: 'play', interactionMode: 'edit', station: null, manualPaused: true, sessionStarted: true })
  })
  const worldScale = () => page.evaluate(() => {
    const tank = window.__aquascapeQA.store.getState().workspace.tank
    const parent = tank.objects.find((o) => o.id === 'support')!
    const plant = tank.objects.find((o) => o.id === 'plant')!
    return plant.scale[0] * parent.scale[0]
  })
  expect(await worldScale()).toBeCloseTo(0.8, 5)
  await page.getByRole('button', { name: 'Scale −', exact: true }).click()
  expect(await worldScale()).toBeCloseTo(0.7, 5)
  await page.getByRole('button', { name: 'Scale +', exact: true }).click()
  expect(await worldScale()).toBeCloseTo(0.8, 5)
})
