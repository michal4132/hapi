import { expect, test } from '@playwright/test'

test.use({
    browserName: 'webkit',
    launchOptions: process.env.PLAYWRIGHT_WEBKIT_PATH
        ? { executablePath: process.env.PLAYWRIGHT_WEBKIT_PATH } : {},
})

declare global {
    interface Window {
        chatPrepend: {
            read(): {
                offset: number
                nativeTop: number
                logicalTop: number
                writes: number
                height: number
                clientHeight: number
                ids: string[]
            }
            prepend(movement: number): void
            search(): void
            bottom(): void
            expand(above: boolean): void
            resize(height: number): void
        }
    }
}

for (const touch of [false, true]) {
    test.describe(touch ? 'touch viewport' : 'desktop viewport', () => {
        test.use({ viewport: { width: 390, height: 844 }, hasTouch: touch, isMobile: touch })

        test.beforeEach(async ({ page }) => {
            await page.goto('/e2e/fixtures/chat-prepend.html')
            await page.waitForFunction(() => Boolean(window.chatPrepend))
        })

        test('repeated prepends preserve native movement without scroll writes', async ({ page }) => {
            const original = await page.evaluate(() => window.chatPrepend.read())
            let expectedOffset = original.offset
            let expectedNativeTop = original.nativeTop
            for (let i = 0; i < 8; i++) {
                const movement = -17
                await page.evaluate(delta => window.chatPrepend.prepend(delta), movement)
                expectedOffset -= movement
                expectedNativeTop += movement
                const current = await page.evaluate(() => window.chatPrepend.read())
                expect(current.nativeTop).toBeCloseTo(expectedNativeTop, 0)
                expect(current.offset).toBeCloseTo(expectedOffset, 0)
                expect(current.writes).toBe(0)
                // Existing rows retain chronological DOM order (including accessibility).
                expect(current.ids.slice(-original.ids.length)).toEqual(original.ids)
            }
        })

        test('search centering, top and bottom coordinates work after loading history', async ({ page }) => {
            await page.evaluate(() => { window.chatPrepend.prepend(0); window.chatPrepend.search() })
            const found = await page.evaluate(() => window.chatPrepend.read())
            expect(found.offset).toBeCloseTo(120, 0)
            expect(found.logicalTop).toBeGreaterThan(0)
            await page.evaluate(() => window.chatPrepend.bottom())
            const tail = await page.evaluate(() => window.chatPrepend.read())
            expect(tail.nativeTop).toBe(0)
            expect(tail.logicalTop).toBe(tail.height - tail.clientHeight)
            await page.locator('#viewport').evaluate(element => { element.scrollTop = -element.scrollHeight })
            const top = await page.evaluate(() => window.chatPrepend.read())
            expect(top.logicalTop).toBe(0)
        })

        test('late layout and keyboard resizing preserve the reading position', async ({ page }) => {
            const before = await page.evaluate(() => window.chatPrepend.read())
            await page.evaluate(() => window.chatPrepend.expand(true))
            const above = await page.evaluate(() => window.chatPrepend.read())
            expect(above.offset).toBeCloseTo(before.offset, 0)
            expect(above.writes).toBe(0)
            await page.evaluate(() => window.chatPrepend.expand(false))
            expect((await page.evaluate(() => window.chatPrepend.read())).offset).toBeCloseTo(before.offset, 0)
            await page.evaluate(() => window.chatPrepend.resize(300))
            expect((await page.evaluate(() => window.chatPrepend.read())).offset).toBeCloseTo(before.offset, 0)
        })
    })
}
