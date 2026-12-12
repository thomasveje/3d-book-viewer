import { test, expect } from '@playwright/test';

// A combined file (case C): the cover's pages and the interior in one PDF, from tests/fixtures/make_test_pdfs.py.
const pick = (page, input, name) => page.locator(input).setInputFiles(`tests/fixtures/out/${name}.pdf`);

test('takes the first pages of a combined file as its cover', async ({ page }) => {
  await page.goto('/');
  await pick(page, '#file', 'combined');
  await expect(page.locator('#name')).toHaveText('combined.pdf, pages 3–122');
  await expect(page.locator('#pages')).toHaveText('120');
  await expect(page.locator('#trim')).toHaveText('148 × 210 mm, A5'); // the cover pages are not mixed page sizes
  await expect(page.locator('#cover-name')).toHaveText('combined.pdf, pages 1–2');
  await expect(page.locator('#cover-pages')).toHaveText('2 (outside and inside)');
  await expect(page.locator('#cover-trim')).toHaveText('303.6 × 210 mm');
  await expect(page.locator('#spine-difference')).toHaveAttribute('data-status', 'ok');

  await pick(page, '#file', 'combined_outside_only'); // replaces book and cover
  await expect(page.locator('#name')).toHaveText('combined_outside_only.pdf, pages 2–121');
  await expect(page.locator('#cover-name')).toHaveText('combined_outside_only.pdf, page 1');
  await expect(page.locator('#cover-pages')).toHaveText('1 (outside; the inside is plain)');
  await expect(page.locator('#spine-difference')).toHaveText('Error: cover spine 4.38 mm too wide (over ±1 mm)');
});

test("removes a combined file's cover and keeps its interior", async ({ page }) => {
  await page.goto('/');
  await pick(page, '#file', 'combined');
  await expect(page.locator('#cover-name')).toHaveText('combined.pdf, pages 1–2');
  await page.getByRole('button', { name: 'Remove cover' }).click();
  await expect(page.locator('#cover')).toBeHidden();
  await expect(page.locator('#name')).toHaveText('combined.pdf, pages 3–122');
  await page.keyboard.press('ArrowRight'); // its pages still render from the document the cover shared
  await expect(page.locator('#spread')).toHaveText('pp. 2–3');
  await expect(page.locator('#scene')).toHaveAttribute('data-pages', 'done');
});

test("keeps a combined file's cover when another interior replaces its own", async ({ page }) => {
  await page.goto('/');
  await pick(page, '#file', 'combined');
  await expect(page.locator('#cover-name')).toHaveText('combined.pdf, pages 1–2');
  await pick(page, '#file', 'interior_odd');
  await expect(page.locator('#name')).toHaveText('interior_odd.pdf');
  await expect(page.locator('#cover-name')).toHaveText('combined.pdf, pages 1–2');
  await page.locator('#in-cover-bleed').fill('3'); // renders the cover again, from the document still open
  await expect(page.locator('#scene')).toHaveAttribute('data-cover', 'done');
});
