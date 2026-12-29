import { expect, test, type Page } from '@playwright/test'

async function ready(page: Page) {
  await page.goto('/?qa')
  await page.waitForFunction(() => Boolean(window.__aquascapeQA))
  await page.evaluate(async () => { const qa = window.__aquascapeQA; await qa.ready(); qa.load('starter'); qa.store.setState({ manualPaused: true }) })
  await expect(page.locator('[data-scene-ready="true"]')).toBeVisible()
}

test('blocking stations gate keyboard, toolbar, pointer and camera together', async ({ page }) => {
  await ready(page)
  await page.evaluate(() => {
    const s = window.__aquascapeQA.store.getState()
    s.setInteractionMode('edit'); s.setName('Undo must stay blocked'); s.selectObject(s.workspace.tank.objects[0].id)
  })
  const before = await page.evaluate(() => structuredClone(window.__aquascapeQA.store.getState().workspace))
  for (const station of ['Settings', 'Client journal', 'Species journal', 'Tanks']) {
    await page.getByRole('button', { name: station, exact: true }).first().click()
    await expect(page.locator('.object-toolbar')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
    await page.keyboard.press('Delete'); await page.keyboard.press('Control+z'); await page.keyboard.press('Meta+z')
    await expect.poll(() => page.evaluate(() => window.__aquascapeQA.store.getState().workspace)).toEqual(before)
    expect(await page.evaluate(() => (window.__aquascapeQA.renderer().controls as unknown as { enabled: boolean }).enabled)).toBe(false)
    await page.mouse.move(950, 450); await page.mouse.down(); await page.mouse.move(1020, 490, { steps: 5 }); await page.mouse.up()
    expect(await page.evaluate(() => window.__aquascapeQA.store.getState().workspace)).toEqual(before)
    await page.keyboard.press('Escape')
  }
  await expect(page.locator('.object-toolbar')).toBeVisible()
  await page.keyboard.press('Delete')
  expect(await page.evaluate(() => window.__aquascapeQA.store.getState().workspace.tank.objects.length)).toBe(before.tank.objects.length - 1)
})

test('recovery survives reload and restores without replacing a named save', async ({ page }) => {
  // Two scene boots plus a real ten-second checkpoint on software-rendered CI.
  test.setTimeout(90000)
  await ready(page)
  await page.evaluate(async () => {
    const s = window.__aquascapeQA.store.getState()
    s.setName('Named original'); await s.saveCurrentWorkspace(); s.setName('Recovered draft')
  })
  await expect.poll(() => page.evaluate(async () => (await window.__aquascapeQA.persistence.loadRecovery())?.workspace.name), { timeout: 12000 }).toBe('Recovered draft')
  const firstTime = await page.evaluate(async () => (await window.__aquascapeQA.persistence.loadRecovery())!.workspace.elapsedSeconds)
  await page.evaluate(() => window.__aquascapeQA.store.getState().setManualPaused(false))
  // Continuous quarter-second life ticks must not starve the recovery debounce.
  await expect.poll(() => page.evaluate(async () => (await window.__aquascapeQA.persistence.loadRecovery())!.workspace.elapsedSeconds), { timeout: 13000 }).toBeGreaterThan(firstTime + 2)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Restore recovery' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'New sandbox', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Restore recovery' }).click()
  await expect.poll(() => page.evaluate(() => window.__aquascapeQA.store.getState().workspace.name)).toBe('Recovered draft')
  await page.evaluate(() => window.__aquascapeQA.store.getState().setManualPaused(true))
  expect(await page.evaluate(async () => (await window.__aquascapeQA.persistence.loadWorkspace('qa-starter'))?.name)).toBe('Named original')
  expect(await page.evaluate(() => window.__aquascapeQA.store.getState().isDirty)).toBe(true)
  // Explicit Save is the only action that replaces this named document.
  await page.evaluate(async () => { await window.__aquascapeQA.store.getState().saveCurrentWorkspace() })
  expect(await page.evaluate(async () => (await window.__aquascapeQA.persistence.loadWorkspace('qa-starter'))?.name)).toBe('Recovered draft')
  expect(await page.evaluate(() => window.__aquascapeQA.persistence.loadRecovery())).toBeNull()
})

test('before/after photos persist, share framing and export a nonblank PNG', async ({ page }) => {
  // Include two GL captures, PNG encode/export and a panel reopen on software CI.
  test.setTimeout(90000)
  await ready(page)
  await page.evaluate(() => {
    const qa = window.__aquascapeQA, workspace = structuredClone(qa.store.getState().workspace)
    workspace.elapsedSeconds = 0; qa.store.getState().replaceWorkspace(workspace)
  })
  await page.getByRole('button', { name: 'Tank photos', exact: true }).click()
  await page.getByRole('button', { name: 'Take baseline' }).click()
  await expect(page.getByRole('img', { name: /Before aquarium/ })).toBeVisible()
  await page.getByRole('button', { name: 'Close tank photos' }).click()
  await page.mouse.move(950, 400); await page.mouse.down({ button: 'right' }); await page.mouse.move(1050, 430, { steps: 8 }); await page.mouse.up({ button: 'right' })
  await page.evaluate(() => {
    const qa = window.__aquascapeQA, workspace = structuredClone(qa.store.getState().workspace)
    workspace.elapsedSeconds = 1200; qa.store.getState().replaceWorkspace(workspace)
  })
  await page.getByRole('button', { name: 'Tank photos', exact: true }).click()
  await page.getByRole('button', { name: 'Capture after' }).click()
  await expect(page.getByRole('img', { name: /After aquarium/ })).toBeVisible()
  const pair = await page.evaluate(() => window.__aquascapeQA.persistence.loadPhotos('qa-starter'))
  expect(pair?.after?.frame).toEqual(pair?.before.frame)
  expect(pair?.after?.image).not.toBe(pair?.before.image)
  expect(pair?.before.image.length).toBeGreaterThan(15000)
  expect(pair?.before.elapsedSeconds).toBe(0); expect(pair?.after?.elapsedSeconds).toBe(1200)
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Download PNG' }).first().click()
  expect((await download).suggestedFilename()).toBe('tank-before.png')
  await page.screenshot({ path: 'output/browser-tests/photo-journal.png' })
  await page.getByRole('button', { name: 'Close tank photos' }).click()
  await page.getByRole('button', { name: 'Tank photos', exact: true }).click()
  await expect(page.getByRole('img', { name: /After aquarium/ })).toBeVisible()
})

test('first-client delivery stays available before optional maturation', async ({ page }) => {
  await ready(page)
  await page.evaluate(() => {
    const qa = window.__aquascapeQA, workspace = qa.fixture('starter')
    workspace.mode = 'studio'; workspace.elapsedSeconds = 30
    for (let i = 0; i < 2; i++) workspace.tank.objects.push({ id: `extra-${i}`, assetId: 'cryptocoryne', position: [-.04 + i * .08, 0, .04], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 })
    qa.store.getState().replaceWorkspace(workspace)
  })
  await page.getByRole('button', { name: 'Client journal', exact: true }).click()
  await expect(page.getByRole('progressbar', { name: 'Optional maturation' })).toHaveAttribute('value', '30')
  await page.getByRole('button', { name: /^Deliver ·/ }).click()
  await expect(page.getByRole('button', { name: 'Delivered', exact: true })).toBeDisabled()
  expect(await page.evaluate(() => window.__aquascapeQA.store.getState().profile.unlockedAssetIds)).toContain('vallisneria')
})

test('a delivered tank comes back as a saved tank after a reload', async ({ page }) => {
  // Two scene boots on software-rendered CI.
  test.setTimeout(90000)
  await ready(page)
  await page.evaluate(() => {
    const qa = window.__aquascapeQA, workspace = qa.fixture('starter')
    workspace.mode = 'studio'; workspace.elapsedSeconds = 29
    for (let i = 0; i < 2; i++) workspace.tank.objects.push({ id: `extra-${i}`, assetId: 'cryptocoryne', position: [-.04 + i * .08, 0, .04], rotation: [0, 0, 0], scale: [1, 1, 1], plantedAt: 0 })
    qa.store.getState().replaceWorkspace(workspace); qa.store.setState({ manualPaused: false })
  })
  // A real second of play leaves a recovery copy behind, as in a normal game.
  await expect.poll(() => page.evaluate(async () => (await window.__aquascapeQA.persistence.loadRecovery())?.sourceWorkspaceId), { timeout: 13000 }).toBe('qa-starter')
  await page.getByRole('button', { name: 'Client journal', exact: true }).click()
  await page.getByRole('button', { name: /^Deliver ·/ }).click()
  await expect(page.getByRole('button', { name: 'Delivered', exact: true })).toBeDisabled()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Continue latest tank' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Restore recovery' })).toHaveCount(0)
})

test('the start card fits a low window and scrolls to its last button', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 640 })
  await ready(page)
  await page.evaluate(async () => {
    const s = window.__aquascapeQA.store.getState()
    await s.saveCurrentWorkspace(); s.setName('Not saved'); await s.saveRecoverySnapshot(); await s.loadRecovery(); s.setScreen('start')
  })
  await expect(page.getByRole('button', { name: 'Restore recovery' })).toBeVisible()
  const box = (await page.locator('.start-card').boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.y + box.height).toBeLessThanOrEqual(640)
  await page.locator('.start-card').getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()

  // Without WebGL 2, the notice and start card never overlap and remain reachable from 320 to 1280 wide and 320 to 844 tall.
  const noWebglContext = await page.context().browser()!.newContext()
  const noWebgl = await noWebglContext.newPage()
  await noWebgl.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
      return type === 'webgl2' ? null : (getContext as (this: HTMLCanvasElement, ...rest: unknown[]) => unknown).call(this, type, ...args)
    } as typeof getContext
  })
  try {
    for (const [width, height] of [[320, 568], [360, 640], [390, 844], [568, 320], [667, 375], [844, 390], [1280, 800]] as const) {
      await noWebgl.setViewportSize({ width, height })
      await noWebgl.goto('/')
      await expect(noWebgl.locator('.scene-message')).toBeVisible()
      const layout = await noWebgl.evaluate(() => {
        const msg = document.querySelector('.scene-message')!
        const card = document.querySelector('.start-card')!
        const mr = msg.getBoundingClientRect()
        const cr = card.getBoundingClientRect()
        const overlapX = Math.min(mr.right, cr.right) - Math.max(mr.left, cr.left)
        const overlapY = Math.min(mr.bottom, cr.bottom) - Math.max(mr.top, cr.top)
        const lines: Array<{ overlapsCard: boolean; uncovered: boolean }> = []
        for (const el of msg.querySelectorAll('strong, p')) {
          const range = document.createRange()
          range.selectNodeContents(el)
          for (const rect of range.getClientRects()) {
            const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
            lines.push({
              overlapsCard: rect.right > cr.left && rect.left < cr.right && rect.bottom > cr.top && rect.top < cr.bottom,
              uncovered: Boolean(hit && msg.contains(hit)),
            })
          }
        }
        return {
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          msgTop: mr.top,
          overlapArea: overlapX > 0 && overlapY > 0 ? overlapX * overlapY : 0,
          lines,
        }
      })
      expect(layout.scrollWidth).toBeLessThanOrEqual(layout.innerWidth)
      expect(layout.msgTop).toBeGreaterThanOrEqual(0)
      expect(layout.overlapArea).toBe(0)
      expect(layout.lines.length).toBeGreaterThan(0)
      for (const line of layout.lines) {
        expect(line.overlapsCard).toBe(false)
        expect(line.uncovered).toBe(true)
      }
      const settingsButton = noWebgl.locator('.start-card').getByRole('button', { name: 'Settings' })
      await settingsButton.scrollIntoViewIfNeeded()
      await settingsButton.click()
      await expect(noWebgl.getByRole('heading', { name: 'Settings' })).toBeVisible()
    }
  } finally {
    await noWebglContext.close()
  }
})
