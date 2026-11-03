import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

test.use({
    browserName: 'webkit',
    launchOptions: process.env.PLAYWRIGHT_WEBKIT_PATH
        ? { executablePath: process.env.PLAYWRIGHT_WEBKIT_PATH } : {},
})
const fixture = readFileSync(new URL('./fixtures/screen-history.html', import.meta.url), 'utf8')
const file = '/sessions/a/file?path=README.md&tab=directories&query=readme'
const files = '/sessions/a/files?tab=directories&query=readme'
async function start(page: Page, initial = file) {
    await page.goto(`/e2e/fixtures/screen-history.html?initial=${encodeURIComponent(initial)}`)
    await expect(page.locator('output')).toHaveText(initial)
}
async function navigate(page: Page, href: string) {
    await page.getByLabel('Destination').fill(href)
    await page.getByRole('button', { name: 'Navigate', exact: true }).click()
    await expect(page.locator('output')).toHaveText(href)
}

test('native Back and arrow follow parents, while Forward remains usable', async ({ page }) => {
    await start(page)
    await page.goBack()
    await expect(page.locator('output')).toHaveText(files)
    await page.goForward()
    await expect(page.locator('output')).toHaveText(file)
    await page.getByRole('button', { name: 'Screen Back' }).click()
    await expect(page.locator('output')).toHaveText(files)
    await page.goBack()
    await expect(page.locator('output')).toHaveText('/sessions/a')
    await page.goBack()
    await expect(page.locator('output')).toHaveText('/sessions')
})

test('session switches, search edits and cross-screen navigation do not become Back steps', async ({ page }) => {
    await start(page, '/sessions/a')
    await navigate(page, '/sessions/b')
    await navigate(page, '/sessions/b/files?query=one')
    await navigate(page, '/sessions/b/files?query=two')
    await navigate(page, '/settings/voice/advanced')
    await page.goBack()
    await expect(page.locator('output')).toHaveText('/settings/voice')
    await page.goBack()
    await expect(page.locator('output')).toHaveText('/settings')
    await page.goBack()
    await expect(page.locator('output')).toHaveText('/sessions')
})

test('consuming a content-search target keeps Back on the screen hierarchy', async ({ page }) => {
    await start(page, '/sessions')
    await navigate(page, '/sessions/a?messageId=older-message&messageQuery=cache')
    await navigate(page, '/sessions/a') // the chat consumes the target with replace
    await page.goBack()
    await expect(page.locator('output')).toHaveText('/sessions')
    await page.goForward()
    await expect(page.locator('output')).toHaveText('/sessions/a')
    await navigate(page, '/sessions/a?messageId=older-message&messageQuery=cache')
    await navigate(page, '/sessions/a')
    await page.getByRole('button', { name: 'Screen Back' }).click()
    await expect(page.locator('output')).toHaveText('/sessions')
})

test('reload does not duplicate parents and image overlays consume Back', async ({ page }) => {
    await start(page)
    const length = await page.evaluate(() => history.length)
    await page.route('**/sessions/**', route => route.request().isNavigationRequest()
        ? route.fulfill({ contentType: 'text/html', body: fixture }) : route.continue())
    await page.reload()
    await expect(page.locator('output')).toHaveText(file)
    expect(await page.evaluate(() => history.length)).toBe(length)
    await page.getByRole('button', { name: 'Open image overlay' }).click()
    await page.goBack()
    await expect(page.locator('#image-overlay')).toHaveCount(0)
    await expect(page.locator('output')).toHaveText(file)
    await page.goBack()
    await expect(page.locator('output')).toHaveText(files)
})

test('Back at the session list can leave the app', async ({ page }) => {
    await page.route('**/outside-app', route => route.fulfill({ body: '<p>Outside app</p>', contentType: 'text/html' }))
    await page.goto('/outside-app')
    await start(page, '/sessions/a')
    await page.goBack()
    await expect(page.locator('output')).toHaveText('/sessions')
    await page.goBack()
    await expect(page.locator('p')).toHaveText('Outside app')
})

test('rapid navigation during an asynchronous history traversal keeps the latest screen', async ({ page }) => {
    await start(page)
    await page.evaluate(() => {
        const input = document.querySelector<HTMLInputElement>('#destination')!
        const button = document.querySelector<HTMLButtonElement>('#navigate')!
        input.value = '/settings/voice/advanced'
        button.click()
        input.value = '/sessions/b/files'
        button.click()
    })
    await expect(page.locator('output')).toHaveText('/sessions/b/files')
    await page.goBack()
    await expect(page.locator('output')).toHaveText('/sessions/b')
    await page.goBack()
    await expect(page.locator('output')).toHaveText('/sessions')
})
