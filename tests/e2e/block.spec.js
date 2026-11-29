import { test, expect } from '@playwright/test';

// The closed interior-only block (M2, PLAN.md section 10), from tests/fixtures/make_test_pdfs.py.
const show = async (page, name) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles(`tests/fixtures/out/${name}.pdf`);
  await expect(page.locator('#scene')).toHaveAttribute('data-view', 'front'); // a new book opens on its front
};
// Screenshots show the canvas only: the buttons over it use system fonts, which differ between machines.
// WebGL in CI is software-rendered (SwiftShader, llvmpipe), whose output can differ by a pixel or two with
// the runner's CPU, so up to 50 pixels may differ. A count, not a share of the canvas: the spine is only
// ~2% of it, so a share large enough to absorb the noise would also let small thickness errors through.
// threshold 0.02 (default 0.2): the edge stripes are a few grey levels apart, and at the default a pixel
// only counts as different well beyond that, so wrong or missing stripes would pass.
const shot = async (page, name) => {
  await page.addStyleTag({ content: '#views { visibility: hidden; }' });
  await expect(page.locator('#scene')).toHaveScreenshot(name, { maxDiffPixels: 50, threshold: 0.02 });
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

// No preset looks at the head, so orbit there: from the spine view, dragging down by more than a
// quarter of the canvas height turns the camera past straight above, where the orbit controls stop it.
test('shows the head of the bare block lit like the other faces', async ({ page }) => {
  await show(page, 'interior');
  await view(page, 'Spine');
  const { x, y, width, height } = await page.locator('#scene').boundingBox();
  await page.mouse.move(x + width / 2, y + height * 0.2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2, y + height * 0.8, { steps: 10 });
  await page.mouse.up();
  await shot(page, 'head.png');
});

test('hides the view buttons until a book is read', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#views')).toBeHidden();
  await page.locator('#file').setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('hello') });
  await expect(page.locator('#status')).toContainText('Could not read');
  await expect(page.locator('#views')).toBeHidden();
});

test('without WebGL2 the panel still works and the view says why', async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      return type === 'webgl2' ? null : getContext.call(this, type, ...rest);
    };
  });
  await page.goto('/');
  await expect(page.locator('#viewer')).toContainText('needs WebGL2');
  await expect(page.locator('#scene')).toBeHidden();
  await page.locator('#file').setInputFiles('tests/fixtures/out/interior.pdf');
  await expect(page.locator('#trim')).toContainText('148 × 210 mm');
  await expect(page.locator('#views')).toBeHidden();
});
