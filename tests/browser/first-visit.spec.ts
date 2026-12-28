import { expect, test, type Page } from '@playwright/test'
import type { AquascapeQA } from '../../src/dev/qa-harness'

declare global { interface Window { __aquascapeQA: AquascapeQA } }

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).first()

async function newTank(page: Page, kind: 'New client tank' | 'New sandbox', path = '/') {
  await page.goto(path)
  await expect(page.locator('[data-scene-ready="true"]')).toBeVisible({ timeout: 20_000 })
  await button(page, kind).click()
}

/** Where a point in the tank or room is on the screen. */
async function onScreen(page: Page, point: [number, number, number]) {
  return page.evaluate((point) => {
    const { camera, gl } = window.__aquascapeQA.renderer()
    const at = camera.position.clone().set(...point).project(camera)
    const rect = gl.domElement.getBoundingClientRect()
    return { x: rect.x + (at.x + 1) * rect.width / 2, y: rect.y + (1 - at.y) * rect.height / 2 }
  }, point)
}

test('an item placed with a click can be dragged right away', async ({ page }) => {
  await newTank(page, 'New sandbox', '/?qa')
  // An empty tank, so nothing is in the way of the drag.
  await page.evaluate(async () => {
    const { ready, store } = window.__aquascapeQA
    await ready()
    const workspace = structuredClone(store.getState().workspace)
    workspace.tank.objects = []
    store.getState().replaceWorkspace(workspace)
    store.setState({ screen: 'play' })
  })
  await button(page, 'Edit').click()
  await page.getByRole('tab', { name: 'Plants' }).click()
  await page.waitForTimeout(500) // Let the build camera settle.
  const count = () => page.evaluate(() => window.__aquascapeQA.store.getState().workspace.tank.objects.length)
  const before = await count()

  await button(page, 'Place Cryptocoryne').click()
  const spot = await onScreen(page, [0, 0.03, 0])
  await page.mouse.move(spot.x - 5, spot.y)
  await page.mouse.move(spot.x, spot.y)
  await page.mouse.click(spot.x, spot.y)
  expect(await count()).toBe(before + 1)
  await expect(button(page, 'Place Cryptocoryne')).toHaveAttribute('aria-pressed', 'false')

  const placed = () => page.evaluate(() => window.__aquascapeQA.store.getState().workspace.tank.objects.at(-1)!.position)
  const from = await placed()
  const target = await onScreen(page, [-0.08, 0.03, 0])
  await page.mouse.move(spot.x, spot.y)
  await page.mouse.down()
  await page.mouse.move(target.x, target.y, { steps: 8 })
  await page.mouse.up()
  expect(await count()).toBe(before + 1)
  expect((await placed())[0]).toBeLessThan(from[0] - 0.02)
})

for (const room of ['Studio', 'Evening'])
  test(`the supplies on the desk open the shelf ready to edit (${room})`, async ({ page }) => {
    await newTank(page, 'New sandbox', '/?qa')
    await page.locator('.top-actions').getByRole('button', { name: 'Settings' }).click()
    await button(page, room).click()
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    const supplies = await onScreen(page, room === 'Studio' ? [-0.46, 0, 0.1] : [-0.46, 0.04, -0.01])
    await page.mouse.click(supplies.x, supplies.y)
    await expect(page.getByRole('heading', { name: 'Scape shelf' })).toBeVisible()
    await expect(button(page, 'Edit')).toHaveClass(/is-active/)
    await expect(page.locator('.object-toolbar')).toBeVisible()
  })

test('the shelf does not name the locked plant', async ({ page }) => {
  await newTank(page, 'New client tank')
  await button(page, 'Edit').click()
  await page.getByRole('tab', { name: 'Plants' }).click()
  const shelf = page.locator('.shelf-drawer')
  await expect(shelf.getByText('Undiscovered')).toBeVisible()
  expect(await shelf.innerHTML()).not.toMatch(/vallisneria/i)
  await page.getByLabel('Find an item').fill('vallisneria')
  await expect(shelf.getByText('No items match.')).toBeVisible()
})

for (const [width, height] of [[1440, 900], [1280, 720], [390, 844]] as const)
  test(`the main action of every panel is in view at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await newTank(page, 'New client tank')
    // True only if clicks along the button's lower edge would reach the button.
    const inView = (name: string | RegExp) => page.locator('.station-drawer').getByRole('button', { name, exact: true }).first()
      .evaluate((node) => {
        const box = node.getBoundingClientRect()
        return [0.05, 0.5, 0.95].every((part) => {
          const top = document.elementFromPoint(box.x + box.width * part, box.bottom - 3)
          return top === node || node.contains(top)
        })
      })
    await button(page, 'Client journal').click()
    await expect.poll(() => inView(/^Deliver/)).toBe(true)
    await page.keyboard.press('Escape')
    await button(page, 'Tank photos').click()
    await button(page, 'Take baseline').click()
    await expect(page.getByRole('img', { name: /Before aquarium/ })).toBeVisible()
    await expect.poll(() => inView('Observe growth')).toBe(true)
    await page.keyboard.press('Escape')
    if (width < 801) return // On a phone the longer panels scroll.
    await page.locator('.top-actions').getByRole('button', { name: 'Settings' }).click()
    for (const name of ['Studio', 'Evening', 'Neutral', 'Midnight']) await expect.poll(() => inView(name), name).toBe(true)
    await page.keyboard.press('Escape')
    await button(page, 'Edit').click()
    for (const name of ['flat', 'mound']) await expect.poll(() => inView(name), name).toBe(true)
  })

test('the title on the start screen comes from the page title', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(await page.title(), { ignoreCase: true })
})
