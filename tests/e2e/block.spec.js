import { test, expect } from '@playwright/test';

// The closed interior-only block (M2, PLAN.md section 10), from tests/fixtures/make_test_pdfs.py.
const show = async (page, name) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles(`tests/fixtures/out/${name}.pdf`);
  await expect(page.locator('#scene')).toHaveAttribute('data-view', 'front'); // a new book opens on its front
  await expect(page.locator('#scene')).toHaveAttribute('data-pages', 'done');
};
// Screenshots show the canvas only: the buttons over it use system fonts, which differ between machines.
// WebGL in CI is software-rendered (SwiftShader, llvmpipe), whose output can differ by a pixel or two with
// the runner's CPU, so up to 0.1% of the pixels (~650) may differ. A real change, such as a page cropped
// 1 mm off or a missing texture, changes far more.
const shot = async (page, name) => {
  await page.addStyleTag({ content: '#views { visibility: hidden; }' });
  await expect(page.locator('#scene')).toHaveScreenshot(name, { maxDiffPixelRatio: 0.001 });
};
const view = async (page, name) => {
  await page.getByRole('button', { name, exact: true }).click();
  await expect(page.locator('#scene')).toHaveAttribute('data-view', name.toLowerCase());
};

test('shows page 1 on the front, cropped to the trim', async ({ page }) => {
  await show(page, 'interior');
  await shot(page, 'front.png');
});

test('shows the last page on the back', async ({ page }) => {
  await show(page, 'interior');
  await view(page, 'Back');
  await shot(page, 'back.png');
});

test('leaves the back blank when the last leaf has no printed back', async ({ page }) => {
  await show(page, 'interior_odd');
  await view(page, 'Back');
  await shot(page, 'back-blank.png');
});

test('re-crops the pages when the bleed is edited', async ({ page }) => {
  await show(page, 'interior');
  await page.locator('#in-bleed').fill('0'); // the bleed now shows on the 154 × 216 mm block
  await expect(page.locator('#scene')).toHaveAttribute('data-pages', 'done');
  await shot(page, 'front-no-bleed.png');
});

test('renders pages with files from our own site only', async ({ page, baseURL }) => {
  const requests = [];
  const warnings = [];
  page.context().on('request', (r) => requests.push(r.url()));
  page.on('console', (m) => m.type() === 'warning' && warnings.push(m.text()));
  await show(page, 'interior'); // its Times and Helvetica are not embedded
  expect(requests.filter((u) => !u.startsWith(baseURL) && !u.startsWith('blob:') && !u.startsWith('data:'))).toEqual([]);
  expect(requests.some((u) => u.includes('/pdfjs/standard_fonts/'))).toBe(true);
  expect(warnings.filter((w) => /font|cmap|wasm/i.test(w))).toEqual([]);
});

test('shows the spine of the bare block', async ({ page }) => {
  await show(page, 'interior');
  await view(page, 'Spine');
  await shot(page, 'spine.png');
});

test('hides the view buttons until a book is read', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#views')).toBeHidden();
  await page.locator('#file').setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('hello') });
  await expect(page.locator('#status')).toContainText('Could not read');
  await expect(page.locator('#views')).toBeHidden();
});
