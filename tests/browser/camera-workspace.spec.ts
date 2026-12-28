import { expect, test } from '@playwright/test'
import type { AquascapeQA } from '../../src/dev/qa-harness'

declare global {
  interface Window { __aquascapeQA: AquascapeQA }
}

for (const sameId of [false, true]) {
  test(`refits after loading ${sameId ? 'changed tank dimensions' : 'a different tank'}`, async ({ page }) => {
    await page.goto('/?qa')
    await page.waitForFunction(() => Boolean(window.__aquascapeQA))
    await page.evaluate(async () => {
      const qa = window.__aquascapeQA
      await qa.ready()
      qa.load('starter')
      qa.store.setState({ interactionMode: 'edit', manualPaused: true })
      qa.settings.getState().setBuildView('angled')
      qa.settings.getState().resetCamera()
    })
    await expect.poll(() => page.evaluate(() => Boolean(window.__aquascapeQA.renderer().camera.type === 'OrthographicCamera'))).toBe(true)
    // Actual navigation creates an unsuitable pose for the next larger tank.
    await page.mouse.move(760, 420)
    await page.mouse.down({ button: 'middle' })
    await page.mouse.move(1030, 430, { steps: 12 })
    await page.mouse.up({ button: 'middle' })
    await page.mouse.wheel(0, -900)
    await page.waitForTimeout(700) // Allow OrbitControls damping to settle.
    const oldPose = await page.evaluate(() => {
      const camera = window.__aquascapeQA.renderer().camera
      return { position: camera.position.toArray(), zoom: camera.zoom }
    })
    await page.evaluate(async (sameId) => {
      const qa = window.__aquascapeQA
      const next = structuredClone(qa.store.getState().workspace)
      next.id = sameId ? next.id : 'qa-larger-tank'
      next.tank = { ...next.tank, widthM: 1, heightM: .5, depthM: .45 }
      await qa.persistence.saveWorkspace(next)
      const loaded = await qa.persistence.loadWorkspace(next.id)
      if (!loaded) throw new Error('Missing saved test tank')
      await qa.store.getState().loadWorkspaceAndReconcile(loaded)
      qa.store.setState({ interactionMode: 'edit', station: 'catalog' })
    }, sameId)
    await expect.poll(() => page.evaluate(() => {
      const qa = window.__aquascapeQA, camera = qa.renderer().camera
      camera.updateMatrixWorld(true)
      const tank = qa.store.getState().workspace.tank
      const margin = 16 * qa.store.getState().uiScale
      for (const x of [-tank.widthM / 2, tank.widthM / 2])
        for (const y of [0, tank.heightM])
          for (const z of [-tank.depthM / 2, tank.depthM / 2]) {
            const p = camera.position.clone().set(x, y, z).project(camera)
            const sx = (p.x + 1) * innerWidth / 2, sy = (1 - p.y) * innerHeight / 2
            if (sx <= 22 * margin || sx >= innerWidth - margin || sy <= 9 * margin || sy >= innerHeight - 10 * margin) return false
          }
      return true
    })).toBe(true)
    const loadedPose = await page.evaluate(() => {
      const camera = window.__aquascapeQA.renderer().camera
      return { position: camera.position.toArray(), zoom: camera.zoom }
    })
    expect(loadedPose).not.toEqual(oldPose)
  })
}
