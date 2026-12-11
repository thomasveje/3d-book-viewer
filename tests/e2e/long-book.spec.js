import { test, expect } from '@playwright/test';
import { show, view } from './helpers.js';

// M3's done criterion: a 1000-page PDF stays smooth (PLAN.md section 10). Pages are rendered on demand and
// at most 40 are kept (section 4), so a long book costs no more than a short one.
test.setTimeout(120_000); // software WebGL renders a long book's pages slowly when tests run side by side
const settled = (page) => expect(page.locator('#scene')).toHaveAttribute('data-pages', 'done', { timeout: 30_000 });

test('keeps memory bounded while jumping all through a 1000-page book', async ({ page }) => {
  await show(page, 'interior_1000');
  await expect(page.locator('#spread')).toHaveText('p. 1');
  // Ten spreads far apart, each wanting ten pages, so the cache has to let go of old ones.
  for (let k = 50; k <= 500; k += 50) {
    await page.locator('#turn').fill(String(k));
    await settled(page);
  }
  await expect(page.locator('#spread')).toHaveText('p. 1000'); // k = 500 of 500 leaves: closed, back up
  // 40 page textures plus the four edge-stripe textures of the two stacks.
  const textures = Number(await page.locator('#scene').getAttribute('data-textures'));
  expect(textures).toBeLessThanOrEqual(44);
  expect(textures).toBeGreaterThan(4); // pages are on show
});

// Frame rate itself is not measured: in CI, software WebGL shares the CPU with the other test workers, so it
// says more about the machine than the viewer. What the viewer controls is the work per frame: the same
// draw calls for a 1000-page book as for a 120-page one, settled and mid-turn.
test('draws a 1000-page book with no more work per frame than a 120-page one', async ({ page }) => {
  await page.clock.install(); // to stop the turn halfway, as in open.spec.js
  const calls = async (name, k, cover) => {
    await show(page, name);
    if (cover) {
      await page.locator('#cover-file').setInputFiles(`tests/fixtures/out/${cover}.pdf`);
      await expect(page.locator('#cover-name')).toHaveText(`${cover}.pdf`);
      await expect(page.locator('#scene')).toHaveAttribute('data-cover', 'done');
    }
    await page.locator('#turn').fill(String(k));
    await view(page, 'Open');
    await settled(page);
    const settledCalls = await page.locator('#scene').getAttribute('data-calls');
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
    await page.keyboard.press('ArrowRight'); // a turn: the leaf is drawn as well
    await page.clock.runFor(350);
    const turning = await page.locator('#scene').getAttribute('data-calls');
    await page.clock.resume();
    expect(turning).not.toBe(settledCalls); // the turning leaf was on show
    return [settledCalls, turning];
  };
  expect(await calls('interior_1000', 250)).toEqual(await calls('interior', 21));
  // With a cover the book has a few more parts (two cards, the spine panel), however many pages it has.
  expect(await calls('interior_1000', 251, 'cover_1000')).toEqual(await calls('interior', 22, 'cover'));
});
