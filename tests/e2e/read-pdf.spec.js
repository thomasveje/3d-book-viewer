import { test, expect } from '@playwright/test';

// Fixtures from tests/fixtures/make_test_pdfs.py.
const open = async (page, name) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles(`tests/fixtures/out/${name}.pdf`);
  await expect(page.locator('#result')).toBeVisible();
};

test('shows the measurements of an A5 interior with a TrimBox', async ({ page }) => {
  await open(page, 'interior_objstreams');
  await expect(page.locator('#pages')).toHaveText('120');
  await expect(page.locator('#trim')).toHaveText('148 × 210 mm');
  await expect(page.locator('#bleed')).toHaveText('3 mm (from the TrimBox)');
  await expect(page.locator('#sheets')).toHaveText('60');
  await expect(page.locator('#block')).toHaveText('7.02 mm (117 µm per sheet)');
});

test('falls back to the default bleed without a TrimBox', async ({ page }) => {
  await open(page, 'interior_no_trimbox');
  await expect(page.locator('#bleed')).toHaveText('3 mm (default, no TrimBox found)');
  await expect(page.locator('#trim')).toHaveText('148 × 210 mm');
});

test('detects a non-ISO size with 5 mm bleed and an odd page count', async ({ page }) => {
  await open(page, 'interior_170x240_5mm');
  await expect(page.locator('#trim')).toHaveText('170 × 240 mm');
  await expect(page.locator('#bleed')).toHaveText('5 mm (from the TrimBox)');
  await open(page, 'interior_odd');
  await expect(page.locator('#pages')).toHaveText('121 (odd: the last leaf has a blank back)');
  await expect(page.locator('#sheets')).toHaveText('61');
});

test('recalculates when bleed and paper are edited', async ({ page }) => {
  await open(page, 'interior');
  await page.locator('#in-bleed').fill('0');
  await expect(page.locator('#trim')).toHaveText('154 × 216 mm');
  await expect(page.locator('#bleed')).toHaveText('0 mm (entered)');
  await page.locator('#in-grammage').fill('100');
  await page.locator('#in-volume').fill('1');
  await expect(page.locator('#block')).toHaveText('6 mm (100 µm per sheet)');
  await page.locator('#in-caliper').fill('80');
  await expect(page.locator('#block')).toHaveText('4.8 mm (80 µm per sheet)');
});

test('ignores empty paper and impossible bleed while typing', async ({ page }) => {
  await open(page, 'interior');
  await page.locator('#in-caliper').fill('');
  await page.locator('#in-grammage').fill('');
  await expect(page.locator('#block')).toHaveText('7.02 mm (117 µm per sheet)');
  await page.locator('#in-bleed').fill('200');
  await expect(page.locator('#trim')).toHaveText('148 × 210 mm');
  await page.locator('#in-bleed').fill('0');
  await expect(page.locator('#trim')).toHaveText('154 × 216 mm');
  await expect(page.locator('#block')).toHaveText('7.02 mm (117 µm per sheet)');
});

test('says so when the file is not a PDF', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('hello') });
  await expect(page.locator('#status')).toContainText('Could not read notes.pdf');
});

test('rejects a PDF with a rotated page and says which', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles('tests/fixtures/out/interior_rotated.pdf');
  await expect(page.locator('#status')).toContainText('Page 60 is rotated');
  await expect(page.locator('#result')).toBeHidden();
});
