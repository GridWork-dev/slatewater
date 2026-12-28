import { expect, test } from '@playwright/test'
import { CATALOG } from '../../src/content/catalog'

test('fetches every catalog model up front, and nothing from other hosts', async ({ page, baseURL }) => {
  const models = new Set<string>()
  const foreign: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.endsWith('.glb')) models.add(url.pathname)
    if (url.protocol.startsWith('http') && url.origin !== baseURL) foreign.push(url.href)
  })
  await page.goto('/')
  await expect(page.locator('[data-scene-ready="true"]')).toBeVisible({ timeout: 20_000 })
  await expect.poll(() => CATALOG.map((asset) => asset.modelUrl).filter((url) => !models.has(url))).toEqual([])
  expect(foreign).toEqual([])
})
