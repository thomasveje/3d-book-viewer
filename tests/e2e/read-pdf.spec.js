import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

// Fixtures from tests/fixtures/make_test_pdfs.py.
const open = async (page, name) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles(`tests/fixtures/out/${name}.pdf`);
  await expect(page.locator('#result')).toBeVisible();
  await expect(page.locator('#file')).toHaveValue(''); // so picking the same file again reloads it
};

test('shows the measurements of an A5 interior with a TrimBox', async ({ page }) => {
  await open(page, 'interior_objstreams');
  await expect(page.locator('#pages')).toHaveText('120');
  await expect(page.locator('#trim')).toHaveText('148 × 210 mm, A5');
  await expect(page.locator('#bleed')).toHaveText('3 mm (from the TrimBox)');
  await expect(page.locator('#in-bleed')).toHaveValue('3'); // the exact value is rounded for the field
  await expect(page.locator('#sheets')).toHaveText('60');
  await expect(page.locator('#block')).toHaveText('7.02 mm (117 µm per sheet)');
});

test('falls back to the default bleed without a readable TrimBox', async ({ page }) => {
  await open(page, 'interior_no_trimbox');
  await expect(page.locator('#bleed')).toHaveText('3 mm (default, no TrimBox read)');
  await expect(page.locator('#trim')).toHaveText('148 × 210 mm, A5');
  await open(page, 'interior_encrypted'); // has a TrimBox, but our reader refuses encrypted PDFs
  await expect(page.locator('#bleed')).toHaveText('3 mm (default, no TrimBox read)');
});

test('detects a non-ISO size with 5 mm bleed and an odd page count', async ({ page }) => {
  await open(page, 'interior_170x240_5mm');
  await expect(page.locator('#trim')).toHaveText('170 × 240 mm');
  await expect(page.locator('#bleed')).toHaveText('5 mm (from the TrimBox)');
  await open(page, 'interior_odd');
  await expect(page.locator('#pages')).toHaveText('121 (odd: the last leaf has a blank back)');
  await expect(page.locator('#sheets')).toHaveText('61');
});

test('flags pages of another size', async ({ page }) => {
  await open(page, 'interior_mixed');
  await expect(page.locator('#trim')).toHaveText('148 × 210 mm, A5; page 7 is another size (mixed page sizes)');
  await expect(page.locator('#trim')).toHaveAttribute('data-status', 'warn');
  await open(page, 'interior');
  await expect(page.locator('#trim')).toHaveText('148 × 210 mm, A5');
  await expect(page.locator('#trim')).toHaveAttribute('data-status', '');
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
  await expect(page.locator('#trim')).toHaveText('148 × 210 mm, A5');
  await page.locator('#in-bleed').fill('0');
  await expect(page.locator('#trim')).toHaveText('154 × 216 mm');
  await expect(page.locator('#block')).toHaveText('7.02 mm (117 µm per sheet)');
  // A new book while the caliper box is still empty gets its own thickness.
  await page.locator('#file').setInputFiles('tests/fixtures/out/interior_odd.pdf');
  await expect(page.locator('#pages')).toHaveText('121 (odd: the last leaf has a blank back)');
  await expect(page.locator('#block')).toHaveText('7.14 mm (117 µm per sheet)');
});

test('reads a PDF dropped on the box or elsewhere on the page', async ({ page }) => {
  const dropFile = async (selector, name) => {
    const b64 = readFileSync(`tests/fixtures/out/${name}.pdf`).toString('base64');
    const dataTransfer = await page.evaluateHandle(([b64, name]) => {
      const dt = new DataTransfer();
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      dt.items.add(new File([bytes], `${name}.pdf`, { type: 'application/pdf' }));
      return dt;
    }, [b64, name]);
    await page.dispatchEvent(selector, 'drop', { dataTransfer });
  };
  await page.goto('/');
  await dropFile('#drop', 'interior');
  await expect(page.locator('#pages')).toHaveText('120');
  await dropFile('h1', 'interior_odd');
  await expect(page.locator('#name')).toHaveText('interior_odd.pdf');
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

test('reloads when the same PDF is picked again', async ({ page }) => {
  await open(page, 'interior');
  await page.locator('#in-bleed').fill('0');
  await expect(page.locator('#bleed')).toHaveText('0 mm (entered)');
  await page.locator('#file').setInputFiles('tests/fixtures/out/interior.pdf');
  await expect(page.locator('#bleed')).toHaveText('3 mm (from the TrimBox)');
});

test('remembers paper and card in this browser', async ({ page }) => {
  await open(page, 'interior');
  await page.locator('#in-grammage').fill('80');
  await page.locator('#in-volume').fill('1.8');
  await expect(page.locator('#block')).toHaveText('8.64 mm (144 µm per sheet)');
  await page.locator('#cover-file').setInputFiles('tests/fixtures/out/cover.pdf');
  await page.locator('#in-card').fill('0.25');
  await page.reload();
  await expect(page.locator('#in-grammage')).toHaveValue('80'); // not what the browser restores: the same here
  await expect(page.locator('#in-volume')).toHaveValue('1.8');
  await expect(page.locator('#in-caliper')).toHaveValue('144');
  await expect(page.locator('#in-card')).toHaveValue('0.25');
  await open(page, 'interior');
  await expect(page.locator('#block')).toHaveText('8.64 mm (144 µm per sheet)');
  await expect(page.locator('#in-bleed')).toHaveValue('3'); // the bleed is the file's, never remembered

  await page.getByRole('button', { name: 'Reset to defaults' }).click();
  await expect(page.locator('#block')).toHaveText('7.02 mm (117 µm per sheet)');
  await expect(page.locator('#in-grammage')).toHaveValue('90');
  await expect(page.locator('#in-card')).toHaveValue('0.3');
  await page.reload();
  await expect(page.locator('#in-caliper')).toHaveValue('117');
});

test('takes no paper with a negative weight or volume, even when the caliper comes out positive', async ({ page }) => {
  await open(page, 'interior');
  await page.locator('#in-grammage').fill('-2');
  await page.locator('#in-volume').fill('-3'); // -2 × -3 = 6 µm
  await expect(page.locator('#in-caliper')).toHaveValue('117');
  await page.reload();
  await expect(page.locator('#in-caliper')).toHaveValue('117');
});

test('takes no paper whose caliper overflows', async ({ page }) => {
  await open(page, 'interior');
  await page.locator('#in-grammage').fill('1e308'); // × 1.3 is finite, but rounds to Infinity
  await expect(page.locator('#block')).toHaveText('7.02 mm (117 µm per sheet)');
  await page.reload();
  await expect(page.locator('#in-grammage')).toHaveValue('90');
});

test('works where the browser blocks storage', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } }));
  await open(page, 'interior');
  await page.locator('#in-caliper').fill('100');
  await expect(page.locator('#block')).toHaveText('6 mm (100 µm per sheet)');
  await page.getByRole('button', { name: 'Reset to defaults' }).click();
  await expect(page.locator('#block')).toHaveText('7.02 mm (117 µm per sheet)');
});

test('names the trim size and trims to a named one', async ({ page }) => {
  await open(page, 'interior_no_bleed'); // the whole page is the trim: 148 × 210
  await expect(page.locator('#in-trim option:checked')).toHaveText('A5, 148 × 210 mm');
  await page.locator('#in-bleed').fill('3');
  await expect(page.locator('#trim')).toHaveText('142 × 204 mm');
  await expect(page.locator('#in-trim')).toHaveValue(''); // Other
  await page.locator('#in-trim').selectOption({ label: '125 × 200 mm' });
  await expect(page.locator('#trim')).toHaveText('125 × 200 mm');
  await expect(page.locator('#bleed')).toHaveText('left 11.5, right 11.5, top 5, bottom 5 mm (entered)');
  await expect(page.locator('#in-bleed')).toHaveValue(''); // not one bleed for every edge
  await expect(page.locator('#in-trim option', { hasText: 'A4' })).toBeDisabled(); // larger than the page
});

test("gives back the TrimBox's bleed when the file's own size is picked", async ({ page }) => {
  await open(page, 'interior_no_gutter_bleed'); // A5, bleed on the outer edge only: not even
  const own = await page.locator('#bleed').textContent();
  expect(own).toContain('(from the TrimBox)');
  await page.locator('#in-trim').selectOption({ label: '125 × 200 mm' });
  await page.locator('#in-trim').selectOption({ label: 'A5, 148 × 210 mm' });
  await expect(page.locator('#bleed')).toHaveText(own);
  await expect(page.locator('#in-bleed')).toHaveValue(''); // not one bleed for every edge
});

test('fills the paper from a preset', async ({ page }) => {
  await open(page, 'interior');
  await expect(page.locator('#in-paper')).toHaveValue('Uncoated offset, 90 g/m²'); // the default
  await page.locator('#in-paper').selectOption({ label: 'Bulky book paper, 80 g/m² at volume 1.8' });
  await expect(page.locator('#in-grammage')).toHaveValue('80');
  await expect(page.locator('#in-volume')).toHaveValue('1.8');
  await expect(page.locator('#block')).toHaveText('8.64 mm (144 µm per sheet)');
  await page.locator('#in-caliper').fill('140'); // the user's own figure
  await expect(page.locator('#in-paper')).toHaveValue('');
});
