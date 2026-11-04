import { expect, test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

for (const mobile of [false, true]) {
    test(`late command results retain identity, outcome and reliable timing (${mobile ? 'mobile' : 'desktop'})`, async ({ page }, testInfo) => {
        test.setTimeout(120_000)
        await page.setViewportSize(mobile ? { width: 412, height: 915 } : { width: 1280, height: 1000 })
        await page.goto('/e2e-fixtures/late-codex-command-fixture.html', { timeout: 90_000, waitUntil: 'domcontentloaded' })
        const failed = page.getByTestId('failed')
        const failedHeader = failed.locator('button[aria-controls]')
        await expect(failedHeader).toBeVisible()
        await expect(failed.locator('[data-terminal-text]')).toHaveText('node failed-server.js')
        await expect(failedHeader.getByText('exit -1', { exact: true })).toBeVisible()
        await expect(failedHeader.getByText('4h 37m 17s', { exact: true })).toBeVisible()
        await expect(failed.getByText('Started', { exact: true })).toHaveCount(0)
        const unknown = page.getByTestId('unknown')
        await expect(unknown.getByText('Started', { exact: true })).toHaveCount(0)
        await expect(unknown.getByText('Duration', { exact: true })).toHaveCount(0)
        await expect(unknown.getByText('0.0s', { exact: true })).toHaveCount(0)
        const successHeader = page.getByTestId('success').locator('button[aria-controls]')
        await expect(successHeader.getByText('2.5s', { exact: true })).toBeVisible()
        const directory = process.env.HAPI_TASK_SCREENSHOTS ?? testInfo.outputDir
        await mkdir(directory, { recursive: true })
        await page.screenshot({ path: join(directory, `late-command-${mobile ? 'mobile' : 'desktop'}-${testInfo.project.name}.png`), fullPage: true })
        // Detailed mode opens the card inline; execution timing has its own disclosure.
        await expect(failedHeader).toHaveAttribute('aria-expanded', 'true')
        const details = failed.locator('details').filter({ hasText: 'Execution details' })
        await expect(details.locator('summary')).toHaveAttribute('aria-expanded', 'false')
        await details.locator('summary').click()
        await expect(details.locator('summary')).toHaveAttribute('aria-expanded', 'true')
        await expect(details.getByText('Duration', { exact: true })).toBeVisible()
        await expect(details.getByText('Started', { exact: true })).toHaveCount(0)
        await expect(details.getByText('4h 37m 17s', { exact: true })).toBeVisible()
        await expect(page.getByRole('dialog')).toHaveCount(0)

        await failedHeader.click()
        await expect(failedHeader).toHaveAttribute('aria-expanded', 'false')
        await expect(failed.locator('[data-tool-expanded]')).toHaveCount(0)
        await expect(failedHeader.getByText('4h 37m 17s', { exact: true })).toBeVisible()
        await failedHeader.click()
        await expect(failedHeader).toHaveAttribute('aria-expanded', 'true')
        await expect(failed.locator('[data-tool-expanded]')).toBeVisible()
        await expect(failed.locator('[data-terminal-text]')).toHaveText('node failed-server.js')
    })
}
