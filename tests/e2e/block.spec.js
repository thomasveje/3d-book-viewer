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
// the runner's CPU, so up to 50 pixels may differ. A count, not a share of the canvas: the spine is only
// ~2% of it, so a share large enough to absorb the noise would also let small thickness errors through.
// Edge shots use threshold 0.02 (default 0.2): the edge stripes are a few grey levels apart, and at the
// default a pixel only counts as different well beyond that, so wrong or missing stripes would pass.
// Page shots keep the default: the browser draws the PDF's text with its own font rasteriser, whose
// anti-aliasing differs slightly between machines, while a page that is cropped wrong or missing differs
// in full contrast (ink against paper).
const shot = async (page, name, threshold = 0.2) => {
  await page.addStyleTag({ content: '#views { visibility: hidden; }' });
  await expect(page.locator('#scene')).toHaveScreenshot(name, { maxDiffPixels: 50, threshold });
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

// Bleed on the outer edge only: page 1 has it on the right, the last page on the left. Cropped by each page's
// own TrimBox, the book looks exactly like the one with bleed all round.
test('crops page 1 by its own TrimBox when the gutter has no bleed', async ({ page }) => {
  await show(page, 'interior_no_gutter_bleed');
  await shot(page, 'front.png');
});

test('crops the last page by its own TrimBox when the gutter has no bleed', async ({ page }) => {
  await show(page, 'interior_no_gutter_bleed');
  await view(page, 'Back');
  await shot(page, 'back.png');
});

test('re-crops the pages when the bleed is edited', async ({ page }) => {
  await show(page, 'interior');
  // Two edits in one go, so the render for 5 is still running when the edit to 0 cancels it.
  // Then the bleed shows on the 154 × 216 mm block.
  await page.locator('#in-bleed').evaluate((el) => {
    for (const v of ['5', '0']) {
      el.value = v;
      el.dispatchEvent(new Event('input'));
    }
  });
  await expect(page.locator('#scene')).toHaveAttribute('data-pages', 'done');
  await shot(page, 'front-no-bleed.png');
  await expect(page.locator('#status')).toBeEmpty(); // a cancelled render is not an error
});

// Freed pages must not be drawn again: three.js would upload the freed textures anew and nothing would free
// them. Counted as WebGL textures alive.
const countTextures = (page) => page.addInitScript(() => {
  const gl = WebGL2RenderingContext.prototype;
  const { createTexture, deleteTexture } = gl;
  window.liveTextures = 0;
  gl.createTexture = function () { window.liveTextures++; return createTexture.call(this); };
  gl.deleteTexture = function (t) { window.liveTextures--; return deleteTexture.call(this, t); };
});
const liveTextures = (page) => page.evaluate(() => window.liveTextures);

test('does not draw freed pages after a file that cannot be read', async ({ page }) => {
  await countTextures(page);
  await show(page, 'interior');
  const before = await liveTextures(page);
  await page.locator('#file').setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('hello') });
  await expect(page.locator('#status')).toContainText('Could not read notes.pdf');
  await page.locator('#file').setInputFiles('tests/fixtures/out/interior.pdf');
  await expect(page.locator('#result')).toBeVisible(); // loaded: data-pages still says 'done' from before until then
  await expect(page.locator('#scene')).toHaveAttribute('data-pages', 'done');
  expect(await liveTextures(page)).toBe(before);
});

test('does not draw freed pages when re-rendering after a failed page', async ({ page }) => {
  await countTextures(page);
  await show(page, 'interior');
  const before = await liveTextures(page);
  // Page 1 fails once (its 2D context is refused); the last page renders.
  await page.evaluate(() => {
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      if (type !== '2d') return getContext.call(this, type, ...rest);
      HTMLCanvasElement.prototype.getContext = getContext;
      return null;
    };
  });
  await page.locator('#in-bleed').fill('2');
  await expect(page.locator('#status')).toContainText('Could not render page 1:');
  await expect.poll(() => liveTextures(page)).toBe(before - 1); // both old pages freed, the new last page made
  await page.locator('#in-bleed').fill('3'); // renders afresh, clearing the error
  await expect(page.locator('#scene')).toHaveAttribute('data-pages', 'done');
  expect(await liveTextures(page)).toBe(before);
});

test('opens a 1000-page book and renders its outer pages', async ({ page }) => {
  await show(page, 'interior_1000');
  await expect(page.locator('#pages')).toHaveText('1000');
  await expect(page.locator('#status')).toBeEmpty();
});

test('says so when the pages cannot be rendered', async ({ page }) => {
  await page.goto('/');
  // Break 2D canvases after the 3D view has its WebGL context, so only the page render fails.
  await page.evaluate(() => (HTMLCanvasElement.prototype.getContext = () => null));
  await page.locator('#file').setInputFiles('tests/fixtures/out/interior.pdf');
  await expect(page.locator('#scene')).toHaveAttribute('data-pages', 'failed');
  await expect(page.locator('#status')).toContainText('Could not render page 1:'); // the first failure, not the last (page 120)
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
  await shot(page, 'spine.png', 0.02);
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
  await shot(page, 'head.png', 0.02);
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
