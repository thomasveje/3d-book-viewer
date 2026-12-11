// Shared by the e2e specs. Fixtures come from tests/fixtures/make_test_pdfs.py.
import { expect } from '@playwright/test';

// Pick files, fixture names or { name, mimeType, buffer }, in the drop zone's input and wait until they are
// read. The wizard opens for the first files of a visit and when files change what the book is made of:
// Skip closes it, for the tests that are not about it.
export async function pick(page, ...files) {
  await page.locator('#file').setInputFiles(files.map((f) => (typeof f === 'string' ? `tests/fixtures/out/${f}.pdf` : f)));
  await expect(page.locator('#drop')).toHaveAttribute('data-state', 'done');
  const skip = page.getByRole('button', { name: 'Skip: use detected + defaults' });
  if (await skip.isVisible()) await skip.click();
}

export const show = async (page, name) => {
  await page.goto('/');
  await pick(page, name);
  await expect(page.locator('#scene')).toHaveAttribute('data-view', 'front'); // a new book opens on its front
  await expect(page.locator('#scene')).toHaveAttribute('data-pages', 'done');
};
// Screenshots show the canvas only: the controls over it use system fonts, which differ between machines.
// WebGL in CI is software-rendered (SwiftShader, llvmpipe), whose output can differ by a pixel or two with
// the runner's CPU, so up to 50 pixels may differ. A count, not a share of the canvas: the spine is only
// ~2% of it, so a share large enough to absorb the noise would also let small thickness errors through.
// Edge shots use threshold 0.02 (default 0.2): the edge stripes are a few grey levels apart, and at the
// default a pixel only counts as different well beyond that, so wrong or missing stripes would pass.
// Page shots keep the default: the browser draws the PDF's text with its own font rasteriser, whose
// anti-aliasing differs slightly between machines, while a page that is cropped wrong or missing differs
// in full contrast (ink against paper).
// Software WebGL in CI can take seconds per frame of a 1000-page book under load, so a shot may take longer
// than the default 5 s to come out the same twice.
export const shot = async (page, name, threshold = 0.2) => {
  await page.addStyleTag({ content: '#views, #pager, #hint { visibility: hidden; }' });
  await expect(page.locator('#scene')).toHaveScreenshot(name, { maxDiffPixels: 50, threshold, timeout: 15_000 });
};
export const view = async (page, name) => {
  await page.getByRole('button', { name, exact: true }).click();
  await expect(page.locator('#scene')).toHaveAttribute('data-view', name.toLowerCase());
};
