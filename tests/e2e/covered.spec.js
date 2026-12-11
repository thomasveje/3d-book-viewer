import { test, expect } from '@playwright/test';
import { shot, show, view } from './helpers.js';

// The paperback cover wrapped round the book (M4, PLAN.md section 10), from tests/fixtures/make_test_pdfs.py.
const label = (page) => page.locator('#spread');
const settled = (page) => expect(page.locator('#scene')).toHaveAttribute('data-pages', 'done');
// Pick a cover and wait until its pages are on the book.
async function cover(page, name) {
  await page.locator('#cover-file').setInputFiles(`tests/fixtures/out/${name}.pdf`);
  await expect(page.locator('#cover-name')).toHaveText(`${name}.pdf`); // read, so its render has started
  await expect(page.locator('#scene')).toHaveAttribute('data-cover', 'done');
  await settled(page);
}

// Each shot hides the controls (helpers.js shot), so a test takes its view first and one shot.
const covered = async (page, name = 'cover') => {
  await show(page, 'interior');
  await cover(page, name);
};

test('wraps the cover round the closed book', async ({ page }) => {
  await covered(page);
  await expect(label(page)).toHaveText('Front cover');
  await shot(page, 'covered-front.png');
});

// In the page: window.frontPixel() is the colour below the middle of the front, as just drawn. Read in the task
// that drew it, before the browser shows it, once scene.js has drawn (in a microtask).
const readFront = (page) => page.evaluate(() => {
  window.frontPixel = async () => {
    await new Promise(queueMicrotask);
    const scene = document.getElementById('scene');
    const copy = document.createElement('canvas');
    copy.width = scene.width;
    copy.height = scene.height;
    const ctx = copy.getContext('2d');
    ctx.drawImage(scene, 0, 0);
    return { rendering: scene.dataset.cover, rgb: [...ctx.getImageData(scene.width / 2, scene.height * 0.8, 1, 1).data.slice(0, 3)] };
  };
});

// A cover bleed typed renders the cover's pages afresh; the book drawn meanwhile keeps the artwork it has.
test('keeps the cover artwork while the cover renders afresh', async ({ page }) => {
  await covered(page);
  await readFront(page);
  const front = await page.evaluate(() => {
    const type = (id, value) => {
      const input = document.getElementById(id);
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    type('in-cover-bleed', '3'); // the same bleed: the pages render afresh all the same
    type('in-card', '0.3'); // the book drawn again, its pages still rendering
    return window.frontPixel();
  });
  expect(front.rendering).toBe('rendering');
  expect(Math.max(...front.rgb)).toBeLessThan(120); // the dark green front, not bare white card
});

// Another cover is bare card until its own pages arrive: never the old cover's artwork.
test('shows a new cover as bare card while it renders', async ({ page }) => {
  await covered(page);
  await readFront(page);
  const read = page.evaluate(() => new Promise((resolve) => {
    const scene = document.getElementById('scene');
    new MutationObserver((_, observer) => {
      if (scene.dataset.cover !== 'rendering') return;
      observer.disconnect();
      // After the draw loadCover asks for once the render has started (an observer runs before that draw).
      queueMicrotask(() => window.frontPixel().then(resolve));
    }).observe(scene, { attributeFilter: ['data-cover'] });
  }));
  await page.locator('#cover-file').setInputFiles('tests/fixtures/out/cover_wrong_spine.pdf');
  const front = await read;
  expect(front.rendering).toBe('rendering');
  expect(Math.min(...front.rgb)).toBeGreaterThan(200); // bare card, not the old cover's dark green
});

test('shows the cover on the spine', async ({ page }) => {
  await covered(page);
  await view(page, 'Spine');
  await shot(page, 'covered-spine.png');
});

test('shows the back cover on the back', async ({ page }) => {
  await covered(page);
  await view(page, 'Back');
  await shot(page, 'covered-back.png');
});

// The wrong-spine cover is designed for a 12 mm spine; the paper gives 7.62 mm. Wrapped round the block as it
// will be printed, its spine artwork creeps 2.19 mm onto the front (and the back), as the printer delivers it.
test('shows a spine designed for other paper creeping onto the front', async ({ page }) => {
  await covered(page, 'cover_wrong_spine');
  await shot(page, 'wrong-spine-front.png');
});

test('shows only the middle of a spine designed for other paper', async ({ page }) => {
  await covered(page, 'cover_wrong_spine');
  await view(page, 'Spine');
  await shot(page, 'wrong-spine.png');
});

test('opens on the inside front cover', async ({ page }) => {
  await covered(page);
  await page.locator('#turn').fill('1');
  await expect(label(page)).toHaveText('Inside front cover · p. 1');
  await view(page, 'Open');
  await settled(page);
  await shot(page, 'inside-front.png');
});

// Page 2 of this cover has no bleed, so it is smaller than page 1; measured on its own page, the inside front
// cover looks exactly as the one with bleed.
test('crops an inside spread without bleed by its own page', async ({ page }) => {
  await covered(page, 'cover_inside_no_bleed');
  await page.locator('#turn').fill('1');
  await view(page, 'Open');
  await settled(page);
  await shot(page, 'inside-front.png');
});

// A combined file (case C) is the cover's two pages and the interior in one: the book looks exactly as from the
// two files, its interior's page 1 being the file's page 3.
test('splits a combined file into cover and interior', async ({ page }) => {
  await show(page, 'combined');
  await expect(page.locator('#cover-name')).toHaveText('combined.pdf, pages 1–2');
  await expect(page.locator('#scene')).toHaveAttribute('data-cover', 'done');
  await page.locator('#turn').fill('1');
  await expect(label(page)).toHaveText('Inside front cover · p. 1');
  await view(page, 'Open');
  await settled(page);
  await shot(page, 'inside-front.png');
});

// A cover 4 mm shorter than the trim leaves 2 mm of bare card at head and tail, as in print.
test('leaves bare card where a short cover has no artwork', async ({ page }) => {
  await covered(page, 'cover_short');
  await shot(page, 'short-cover-front.png');
});

test('ends on the inside back cover and the back cover', async ({ page }) => {
  await covered(page);
  await page.keyboard.press('End');
  await expect(label(page)).toHaveText('Back cover');
  await page.locator('#turn').fill('61');
  await expect(label(page)).toHaveText('p. 120 · Inside back cover');
  await view(page, 'Open');
  await settled(page);
  await shot(page, 'inside-back.png');
});

test('turns the front cover', async ({ page }) => {
  await page.clock.install();
  await covered(page);
  await view(page, 'Open');
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.clock.runFor(16 - ((await page.evaluate(() => performance.now())) % 16));
  await page.keyboard.press('ArrowRight');
  await page.clock.runFor(16); // the first frame starts the turn
  await page.clock.runFor(350); // half of the 700 ms turn
  await expect(label(page)).toHaveText('Inside front cover · p. 1');
  await settled(page);
  await shot(page, 'cover-mid-turn.png');
});

test('keeps the reader in place as a cover comes and goes', async ({ page }) => {
  await show(page, 'interior');
  await page.locator('#turn').fill('21');
  await expect(label(page)).toHaveText('pp. 42–43');
  await cover(page, 'cover');
  await expect(label(page)).toHaveText('pp. 42–43');
  await expect(page.locator('#turn')).toHaveAttribute('max', '62');
  await cover(page, 'cover_wrong_spine'); // a swap keeps the place too
  await expect(label(page)).toHaveText('pp. 42–43');
  await page.getByRole('button', { name: 'Remove cover' }).click();
  await expect(label(page)).toHaveText('pp. 42–43');
  await expect(page.locator('#turn')).toHaveAttribute('max', '60');
  await page.keyboard.press('Home');
  await expect(label(page)).toHaveText('p. 1');
});

test('turns the page under a click on the cover', async ({ page }) => {
  await covered(page);
  const { x, y, width, height } = await page.locator('#scene').boundingBox();
  // Retried in Firefox only, whose workers share one X display, as in open.spec.js.
  const step = async () => {
    if ((await label(page).textContent()) === 'Front cover') await page.mouse.click(x + width / 2, y + height / 2);
    await expect(label(page)).toHaveText('Inside front cover · p. 1', { timeout: 1000 });
  };
  await (test.info().project.name === 'firefox' ? expect(step).toPass() : step());
});

// From the cover, the block is drawn as thick as the cover's spine leaves it: 12 − 2 × 0.3 = 11.4 mm, so the
// wrong-spine cover lands as designed, its spine band exactly on the spine (PLAN.md section 3).
const fromCover = async (page) => {
  await covered(page, 'cover_wrong_spine');
  await page.getByRole('radio', { name: 'cover' }).check();
  await expect(page.locator('#block')).toHaveText("11.4 mm in 3D, from the cover's spine (the paper gives 7.02 mm)");
};

test('draws the book as thick as the cover says, when asked', async ({ page }) => {
  await fromCover(page);
  await expect(page.locator('#spine-difference')).toHaveAttribute('data-status', 'error'); // the check stays the paper's
  await shot(page, 'from-cover-front.png');
});

test('fits a spine designed for other paper when drawn from the cover', async ({ page }) => {
  await fromCover(page);
  await view(page, 'Spine');
  await shot(page, 'from-cover-spine.png');
});

test('goes back to the paper', async ({ page }) => {
  await fromCover(page);
  await page.getByRole('radio', { name: 'paper calculation' }).check();
  await expect(page.locator('#block')).toHaveText('7.02 mm (117 µm per sheet)');
  await page.getByRole('radio', { name: 'cover' }).check();
  await page.getByRole('button', { name: 'Remove cover' }).click(); // nothing to take the spine from
  await expect(page.locator('#block')).toHaveText('7.02 mm (117 µm per sheet)');
});

test("says when the cover's spine is too narrow for the card", async ({ page }) => {
  await fromCover(page);
  await page.getByLabel('Cover card thickness (mm)').fill('7'); // 2 × 7 mm card, more than the 12 mm spine
  await expect(page.locator('#block')).toHaveText("7.02 mm (117 µm per sheet; the cover's spine is too narrow for the card)");
});

test('starts on the paper after a reload, whatever the browser restores', async ({ page }) => {
  await fromCover(page);
  await page.reload(); // Firefox keeps a checked radio over a reload
  await expect(page.locator('[name=spine-from][value=paper]')).toBeChecked(); // hidden until a cover is loaded
});
