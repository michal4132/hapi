import { expect, test } from '@playwright/test'

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } })

for (const { width, position } of [390, 1280].flatMap(width =>
    (['first', 'last'] as const).map(position => ({ width, position })),
)) {
    test(`expanded diffs retain horizontal scrolling without overlapping the next row: ${position} file, ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 })
        await page.addInitScript(() => localStorage.setItem('hapi-code-wrap', '0'))
        await page.goto('/e2e-fixtures/diff-scrollbar-fixture.html')
        const usesWebkitStyles = await page.evaluate(() => CSS.supports('selector(::-webkit-scrollbar)'))
        const card = page.getByTestId('toolcard-codex-patch')
        await card.locator('[data-tool-card] > div:first-child button[aria-expanded]').click()
        const files = card.locator('[data-patch-file]')
        const file = position === 'first' ? files.first() : files.last()
        const toggle = file.locator('button[aria-expanded]')
        const scroller = file.locator('.overflow-x-auto, .overflow-x-scroll, .overflow-x-hidden')

        for (let opening = 0; opening < 2; opening++) {
            await toggle.click()
            await scroller.evaluate(element => {
                const viewport = element.closest('.chat-scroll-y')!
                viewport.scrollTop += element.getBoundingClientRect().bottom - viewport.getBoundingClientRect().bottom + 80
            })
            await expect(scroller).toHaveCSS('scrollbar-width', usesWebkitStyles ? 'auto' : 'thin')
            if (usesWebkitStyles) await expect(scroller).toHaveCSS('scrollbar-color', 'auto')
            const geometry = await scroller.evaluate((element) => {
                element.scrollLeft = 0
                const row = element.closest('[data-patch-file]')!
                const following = row.nextElementSibling ?? row.closest('[data-tool-card]')!.querySelector('details')!
                const rect = element.getBoundingClientRect()
                return {
                    bottom: rect.bottom,
                    nextTop: following.getBoundingClientRect().top,
                    parentBottom: element.parentElement!.getBoundingClientRect().bottom,
                    contentHeight: element.scrollHeight,
                    clientHeight: element.clientHeight,
                    scrollbarHeight: element.offsetHeight - element.clientHeight,
                    thumbX: rect.left + element.clientWidth * element.clientWidth / element.scrollWidth / 2,
                    thumbY: rect.top + element.clientHeight + (element.offsetHeight - element.clientHeight) / 2,
                }
            })
            expect(geometry.bottom).toBeLessThanOrEqual(geometry.parentBottom)
            expect(geometry.bottom).toBeLessThanOrEqual(geometry.nextTop)
            expect(geometry.contentHeight).toBe(geometry.clientHeight)
            if (usesWebkitStyles) expect(geometry.scrollbarHeight).toBe(10)
            await page.mouse.move(geometry.thumbX, geometry.thumbY)
            await page.mouse.down()
            await page.mouse.move(geometry.thumbX + 80, geometry.thumbY, { steps: 5 })
            await page.mouse.up()
            await expect.poll(() => scroller.evaluate(el => el.scrollLeft)).toBeGreaterThan(0)

            await file.getByRole('button', { name: 'Enable word wrap' }).click()
            await expect.poll(() => scroller.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
            expect(await scroller.evaluate(el => el.offsetHeight - el.clientHeight)).toBe(0)
            await file.getByRole('button', { name: 'Disable word wrap' }).click()
            await expect.poll(() => scroller.evaluate(el => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0)
            expect(await scroller.evaluate(el => ({
                overlap: el.getBoundingClientRect().bottom - el.parentElement!.getBoundingClientRect().bottom,
                verticalOverflow: el.scrollHeight - el.clientHeight,
            }))).toEqual({ overlap: 0, verticalOverflow: 0 })
            await toggle.click()
        }
    })
}
