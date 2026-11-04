import { expect, test } from '@playwright/test'

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } })

test('saves terminal and diff wrapping independently across reloads', async ({ page }) => {
    await page.goto('/e2e-fixtures/diff-scrollbar-fixture.html')
    const terminal = page.getByTestId('toolcard-terminal')
    const patch = page.getByTestId('toolcard-codex-patch')
    const openTerminal = async () => {
        await terminal.locator('[data-tool-card] > div:first-child button[aria-expanded]').click()
        return terminal.locator('[data-tool-section] button[aria-pressed]').first()
    }
    const openDiff = async () => {
        await patch.locator('[data-tool-card] > div:first-child button[aria-expanded]').click()
        const file = patch.locator('[data-patch-file]').first()
        await file.locator('button[aria-expanded]').click()
        return file.locator('button[aria-pressed]')
    }

    const terminalWrap = await openTerminal()
    await expect(terminalWrap).toHaveAttribute('aria-pressed', 'false')
    await terminalWrap.click()
    await expect(terminal.locator('[data-tool-output] button[aria-pressed]')).toHaveAttribute('aria-pressed', 'true')
    await expect(await openDiff()).toHaveAttribute('aria-pressed', 'false')

    await page.reload()
    await expect(await openTerminal()).toHaveAttribute('aria-pressed', 'true')
    const diffWrap = await openDiff()
    await expect(diffWrap).toHaveAttribute('aria-pressed', 'false')
    await diffWrap.click()
    await expect(await openTerminal()).toHaveAttribute('aria-pressed', 'true')
    await terminalWrap.click()
    await expect(await openDiff()).toHaveAttribute('aria-pressed', 'true')

    await page.reload()
    await expect(await openTerminal()).toHaveAttribute('aria-pressed', 'false')
    await expect(await openDiff()).toHaveAttribute('aria-pressed', 'true')
})

for (const width of [390, 1280]) {
    test(`terminal wraps heredoc commands and unbroken output, ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 })
        await page.goto('/e2e-fixtures/terminal-wrap-fixture.html')
        const terminal = page.getByTestId('terminal-heredoc')
        const sections = terminal.locator('[data-tool-section]')
        const wrapButton = sections.first().locator('button[aria-pressed]')
        await expect(wrapButton).toHaveAttribute('aria-pressed', 'false')
        await terminal.getByRole('button', { name: 'Show full command', exact: true }).click()
        const originalText = await terminal.locator('pre').allTextContents()

        for (const wrap of [true, false]) {
            await wrapButton.click()
            for (const index of [0, 1]) {
                const section = sections.nth(index)
                await expect(section.locator('button[aria-pressed]')).toHaveAttribute('aria-pressed', String(wrap))
                const pre = section.locator('pre')
                expect(await pre.textContent()).toBe(originalText[index])
                const overflow = () => section.locator('.code-scrollbar').evaluate(element => element.scrollWidth - element.clientWidth)
                if (wrap) {
                    await expect.poll(overflow).toBeLessThanOrEqual(1)
                    // Inspect text geometry too: hiding overflow must not mask unwrapped content.
                    const rightOverflow = await pre.evaluate(element => {
                        const range = document.createRange()
                        range.selectNodeContents(element)
                        return Math.max(...Array.from(range.getClientRects(), rect => rect.right)) - element.getBoundingClientRect().right
                    })
                    expect(rightOverflow).toBeLessThanOrEqual(1)
                } else {
                    await expect.poll(overflow).toBeGreaterThan(0)
                }
            }
        }
    })

    test(`terminal scrollbars stay above their following controls in chat, ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 })
        await page.goto('/e2e-fixtures/diff-scrollbar-fixture.html')
        const terminal = page.getByTestId('toolcard-terminal')
        await terminal.locator('[data-tool-card] > div:first-child button[aria-expanded]').click()
        const sections = terminal.locator('[data-tool-section]')

        for (const index of [0, 1]) {
            const section = sections.nth(index)
            await expect(section.locator('button[aria-pressed]')).toHaveAttribute('aria-pressed', 'false')
            const toggle = section.locator('[data-tool-section-toggle]')
            for (const expanded of [false, true, false]) {
                if (await toggle.getAttribute('aria-expanded') !== String(expanded)) await toggle.click()
                const scroller = section.locator('div[id]')
                await scroller.evaluate(element => {
                    const chat = element.closest('.chat-scroll-y')!
                    chat.scrollTop += element.getBoundingClientRect().bottom - chat.getBoundingClientRect().bottom + 80
                })
                const geometry = await scroller.evaluate(element => {
                    element.scrollLeft = 0
                    const rect = element.getBoundingClientRect()
                    const next = element.closest('[data-tool-section]')!.querySelector('[data-tool-section-toggle]')!
                    return {
                        overlap: rect.bottom - next.getBoundingClientRect().top,
                        scrollbarHeight: element.offsetHeight - element.clientHeight,
                        x: rect.left + element.clientWidth * element.clientWidth / element.scrollWidth / 2,
                        y: rect.top + element.clientHeight + (element.offsetHeight - element.clientHeight) / 2,
                    }
                })
                expect(geometry.overlap).toBeLessThanOrEqual(0)
                const usesWebkitStyles = await page.evaluate(() => CSS.supports('selector(::-webkit-scrollbar)'))
                if (usesWebkitStyles) {
                    await expect(scroller).toHaveCSS('scrollbar-width', 'auto')
                    await expect(scroller).toHaveCSS('scrollbar-color', 'auto')
                    expect(geometry.scrollbarHeight).toBe(10)
                }
                await page.mouse.move(geometry.x, geometry.y)
                await page.mouse.down()
                await page.mouse.move(geometry.x + 60, geometry.y, { steps: 5 })
                await page.mouse.up()
                await expect.poll(() => scroller.evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
                await expect(toggle).toHaveAttribute('aria-expanded', String(expanded))
            }
        }
    })

    test(`terminal previews keep whole lines at every font size, ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 })
        await page.goto('/e2e-fixtures/terminal-wrap-fixture.html')
        const terminal = page.getByTestId('terminal-tool-preview')
        const sections = terminal.locator('[data-tool-section]')
        await expect(sections).toHaveCount(2)

        for (const scale of [0.8, 0.9, 1, 1.1, 1.2, 1.3]) {
            await page.evaluate(value => document.documentElement.style.setProperty('--app-font-scale', String(value)), scale)
            for (const wrap of [true, false]) {
                for (const [index, lines] of [4, 12].entries()) {
                    const section = sections.nth(index)
                    const wrapButton = section.locator('button[aria-pressed]')
                    if (await wrapButton.getAttribute('aria-pressed') !== String(wrap)) await wrapButton.click()
                    const pre = section.locator('pre')
                    await expect.poll(() => pre.evaluate((element, lines) => {
                        const clip = element.parentElement!
                        const viewport = clip.parentElement!
                        const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight)
                        const edgeError = element.closest('[data-tool-output]')
                            ? element.getBoundingClientRect().bottom - clip.getBoundingClientRect().bottom
                            : element.getBoundingClientRect().top - clip.getBoundingClientRect().top
                        return Math.max(
                            Math.abs(clip.clientHeight - lines * lineHeight),
                            Math.abs(edgeError),
                            viewport.scrollHeight - viewport.clientHeight,
                        )
                    }, lines)).toBeLessThanOrEqual(1)
                    if (!wrap) {
                        expect(await pre.evaluate(element => {
                            const viewport = element.parentElement!.parentElement!
                            viewport.scrollLeft = 100
                            return viewport.scrollLeft
                        })).toBeGreaterThan(0)
                    }
                }
            }
        }

        const output = sections.nth(1)
        await output.getByRole('button', { name: 'Show full output (stdout)' }).click()
        await expect(output.locator('pre')).toContainText('line-0 ')
        expect(await output.locator('pre').evaluate(element =>
            element.parentElement!.clientHeight / Number.parseFloat(getComputedStyle(element).lineHeight)
        )).toBeCloseTo(20)
        await output.getByRole('button', { name: 'Show less (stdout)' }).click()
        await expect(output.locator('pre')).not.toContainText('line-0 ')
    })
}
