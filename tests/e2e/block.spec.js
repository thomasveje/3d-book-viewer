import { test, expect } from '@playwright/test';

// The closed interior-only block (M2, PLAN.md section 10), from tests/fixtures/make_test_pdfs.py.
const show = async (page, name) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles(`tests/fixtures/out/${name}.pdf`);
  await expect(page.locator('#scene')).toHaveAttribute('data-view', 'front'); // a new book opens on its front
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
