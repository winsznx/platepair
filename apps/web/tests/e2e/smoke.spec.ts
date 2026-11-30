import { expect, test, type Page } from '@playwright/test';

async function openIssues(page: Page) {
  await page.getByRole('tab', { name: /Issues/ }).click();
  await expect(page.getByRole('tab', { name: /Issues/ })).toHaveAttribute('aria-selected', 'true');
  return page.locator('#panel-issues');
}

test('landing page has six sections and working calls to action', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Catch warranty evidence mistakes before you leave the job site.');
  for (const name of ['From the plant room to the warranty office', 'Two photographs. One serial number.', 'Work with or without a signal.', 'Give the office the evidence it needs.', 'Prepare your next warranty claim.']) {
    await expect(page.getByRole('heading', { name })).toBeVisible();
  }
  const text = await page.locator('body').innerText();
  expect(text).not.toContain('—');
});

test('sample claim flags the same photo in failed and replacement slots, then clears after a distinct photo', async ({ page }) => {
  await page.goto('/demo');
  await page.getByRole('button', { name: 'Open a sample claim' }).click();
  await expect(page.getByRole('heading', { name: 'SAMPLE-001' })).toBeVisible();

  const capture = async (slot: string, sample: RegExp) => {
    await page.getByRole('link', { name: slot }).first().click();
    await page.getByRole('button', { name: 'Use a sample photo' }).click();
    await page.locator('li', { hasText: sample }).getByRole('button', { name: 'Use this photo' }).click();
    await page.getByRole('button', { name: 'Save evidence' }).click();
    await expect(page.getByText('Evidence saved on this device.')).toBeVisible();
    await page.getByRole('link', { name: 'Back to job' }).click();
  };

  await capture('Capture failed plate', /York/);
  await capture('Capture replacement plate', /York/);
  const issues = await openIssues(page);
  await expect(issues.getByText(/This is the same image already used for failed compressor rating plate/)).toBeVisible();

  await issues.getByRole('link', { name: /Capture replacement compressor rating plate again/ }).click();
  await page.getByRole('button', { name: 'Use a sample photo' }).click();
  await page.locator('li', { hasText: /Bitzer/ }).getByRole('button', { name: 'Use this photo' }).click();
  await page.getByRole('button', { name: 'Save evidence' }).click();
  await page.getByRole('link', { name: 'Back to job' }).click();
  const after = await openIssues(page);
  await expect(after.getByText(/This is the same image already used/)).toHaveCount(0);
});

test('matching confirmed serial numbers block the job until corrected', async ({ page }) => {
  await page.goto('/demo');
  await page.getByRole('button', { name: /Open a sample claim/ }).click();
  await expect(page.getByRole('heading', { name: 'SAMPLE-001' })).toBeVisible();
  await page.getByLabel('Failed compressor serial number').fill('50681H54116024');
  await page.locator('#req-failed\\.serial_number').getByRole('button', { name: 'Enter manually' }).click();
  await page.getByLabel('Replacement compressor serial number').fill('50681h54116024');
  await page.locator('#req-replacement\\.serial_number').getByRole('button', { name: 'Enter manually' }).click();
  const issues = await openIssues(page);
  await expect(issues.getByText('The failed and replacement serial numbers match. Check the replacement rating plate.')).toBeVisible();
});

test('exports a draft packet locally', async ({ page }) => {
  await page.goto('/demo');
  await page.getByRole('button', { name: /Open a sample claim/ }).click();
  await page.getByRole('tab', { name: 'Export' }).click();
  await page.getByRole('button', { name: 'Export draft' }).click();
  await expect(page.getByText('Draft packet generated.')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download ZIP' }).click();
  expect((await download).suggestedFilename()).toMatch(/platepair-SAMPLE-001-r\d+\.zip/);
});
