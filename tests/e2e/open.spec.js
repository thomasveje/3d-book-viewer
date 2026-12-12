import { test, expect } from '@playwright/test';
import { shot, show, view, pick } from './helpers.js';

// The open book and paging through it (M3, PLAN.md section 10).
const label = (page) => page.locator('#spread');
const settled = (page) => expect(page.locator('#scene')).toHaveAttribute('data-pages', 'done');

test('opens to a spread across the gutter', async ({ page }) => {
  await show(page, 'interior');
  await page.locator('#turn').fill('21');
  await expect(label(page)).toHaveText('pp. 42–43');
  await view(page, 'Open');
  await settled(page);
  await shot(page, 'spread.png');
});

// The paper darkens toward the gutter (geometry.js gutterShade). Only the strip either side of the spine is
// compared, at the low threshold the edge shots use: the shading is a few grey levels, which the default
// would let through, and the inner margin there carries no text. Opens the pp. 42–43 spread and returns the
// check, which compares that strip with gutter.png.
async function gutter(page) {
  await show(page, 'interior');
  await page.locator('#turn').fill('21');
  await view(page, 'Open');
  await settled(page);
  const { x, y, width, height } = await page.locator('#scene').boundingBox();
  const clip = { x: x + width / 2 - 40, y: y + height * 0.3, width: 80, height: height * 0.4 }; // page coordinates
  await page.addStyleTag({ content: '#views, #pager, #hint { visibility: hidden; }' });
  return () => expect(page).toHaveScreenshot('gutter.png', { clip, maxDiffPixels: 50, threshold: 0.02, timeout: 15_000 });
}

test('darkens the open pages toward the gutter', async ({ page }) => {
  await (await gutter(page))();
});

// As a turn starts, the leaf lifting off the right page is shaded like that page was: the gutter doesn't flash.
test('keeps the gutter shading as a turn starts', async ({ page }) => {
  await page.clock.install();
  const check = await gutter(page);
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.keyboard.press('ArrowRight');
  await page.clock.runFor(16); // the first frame starts the turn: the leaf still lies on the right
  await check();
});

// Seen low from the tail at pp. 2–3, the first leaf climbs from the table to the gutter on top of the block:
// all leaves are bound at the spine, so the side of the unturned ones doesn't stand there as a wall (geometry.js binding).
// Halfway through the next turn the gutter has slid with it: the leaf hangs from it, over both stacks
// (geometry.js turnBinding). The page clock drives the frames, as in 'bends the leaf as it turns'.
test('binds the leaves at the spine, with no wall of paper at the gutter', async ({ page }) => {
  await page.clock.install();
  await show(page, 'interior');
  await page.keyboard.press('ArrowRight');
  await expect(label(page)).toHaveText('pp. 2–3');
  await view(page, 'Open');
  await settled(page);
  const { x, y, width, height } = await page.locator('#scene').boundingBox();
  await page.mouse.move(x + width * 0.02, y + height * 0.5); // off the pages, so the press only rotates
  await page.mouse.down();
  await page.mouse.move(x + width * 0.02, y + height * 0.5 - 170, { steps: 8 });
  await page.mouse.up();
  await shot(page, 'gutter-side.png', 0.02);
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.clock.runFor(16 - ((await page.evaluate(() => performance.now())) % 16));
  await page.keyboard.press('ArrowRight');
  await page.clock.runFor(16); // the first frame starts the turn
  await page.clock.runFor(350); // half of the 700 ms turn
  await expect(label(page)).toHaveText('pp. 4–5');
  await shot(page, 'gutter-side-mid-turn.png', 0.02);
});

// Pages 40 and 41 carry one picture across the gutter: cropped by each page's TrimBox, it lines up.
test('lines up a full-bleed spread across the gutter', async ({ page }) => {
  await show(page, 'interior');
  await page.locator('#turn').fill('20');
  await expect(label(page)).toHaveText('pp. 40–41');
  await view(page, 'Open');
  await settled(page);
  await shot(page, 'spread-full-bleed.png');
});

test('turns with the arrow keys, Home and End', async ({ page }) => {
  await show(page, 'interior');
  await expect(label(page)).toHaveText('p. 1');
  await page.keyboard.press('ArrowLeft'); // nothing before the front
  await expect(label(page)).toHaveText('p. 1');
  await page.keyboard.press('ArrowRight');
  await expect(label(page)).toHaveText('pp. 2–3');
  await expect(page.locator('#turn')).toHaveAttribute('aria-valuetext', 'pp. 2–3'); // read out, not the leaf count
  await page.keyboard.press('End');
  await expect(label(page)).toHaveText('p. 120');
  await page.keyboard.press('ArrowLeft');
  await expect(label(page)).toHaveText('pp. 118–119');
  await page.keyboard.press('Home');
  await expect(label(page)).toHaveText('p. 1');
  // Typing in a panel field doesn't turn pages.
  await page.locator('#in-bleed').press('ArrowRight');
  await expect(label(page)).toHaveText('p. 1');
});

// The file picker keeps the focus after its dialog closes, and gets it back when the wizard, which the first
// file opens, is closed: it is no field to type in.
test('turns with the keys right after picking a file', async ({ page }) => {
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#file').click();
  await (await chooser).setFiles('tests/fixtures/out/interior.pdf');
  await expect(page.locator('#wizard')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#wizard')).toBeHidden();
  await page.keyboard.press('ArrowRight');
  await expect(label(page)).toHaveText('pp. 2–3');
});

test('turns with the buttons, which stop at the ends', async ({ page }) => {
  await show(page, 'interior_odd');
  await expect(page.locator('#prev')).toBeDisabled();
  await page.locator('#next').click();
  await expect(label(page)).toHaveText('pp. 2–3');
  await page.locator('#prev').click();
  await expect(label(page)).toHaveText('p. 1');
  await page.keyboard.press('End');
  await expect(label(page)).toHaveText('Blank back'); // 121 pages: the last leaf's back is unprinted
  await expect(page.locator('#next')).toBeDisabled();
});

// From where the closed book's Front view left it: a camera moved by the turn would show another picture.
test('keeps the camera where it is when a leaf turns', async ({ page }) => {
  await show(page, 'interior');
  await page.keyboard.press('ArrowRight');
  await expect(label(page)).toHaveText('pp. 2–3');
  await settled(page);
  await shot(page, 'turned.png');
});

test('has no spine view while the book is open', async ({ page }) => {
  await show(page, 'interior');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('button', { name: 'Spine', exact: true })).toBeDisabled();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.getByRole('button', { name: 'Spine', exact: true }).click({ force: true }); // a real click, which a disabled button doesn't pass on
  await expect(page.locator('#scene')).toHaveAttribute('data-view', 'front');
  expect(errors).toEqual([]);
  await page.keyboard.press('Home');
  await expect(page.getByRole('button', { name: 'Spine', exact: true })).toBeEnabled();
});

test('shows page 1 under the open book from the front', async ({ page }) => {
  await show(page, 'interior');
  await page.locator('#turn').fill('21');
  await view(page, 'Front');
  await settled(page);
  await shot(page, 'open-front.png');
});

test('starts a new book closed', async ({ page }) => {
  await show(page, 'interior');
  await page.keyboard.press('End');
  await pick(page, 'interior_odd');
  await expect(page.locator('#pages')).toContainText('121');
  await expect(label(page)).toHaveText('p. 1');
});

// A file that can't be read while a leaf turns changes nothing; the next book turns again. The page clock
// drives the animation frames, so the file fails mid-turn every run.
test('turns again after a file failed mid-turn', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install();
  await show(page, 'interior');
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.keyboard.press('ArrowRight');
  await page.clock.runFor(100); // the turn is under way
  await pick(page, { name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('hello') });
  await expect(page.locator('#status')).toContainText('Could not read notes.pdf');
  await page.clock.runFor(100); // the turn goes on
  await pick(page, 'interior'); // same page, no reload
  await expect(label(page)).toHaveText('p. 1');
  await page.keyboard.press('ArrowRight');
  await page.clock.runFor(1000);
  await expect(page.getByRole('button', { name: 'Spine', exact: true })).toBeDisabled(); // open: the leaf has turned
  expect(errors).toEqual([]);
});

// The page clock drives the animation frames, so the turn can be stopped exactly halfway. Its frames come
// every 16 ms of page time; the clock is paused on one, so every run sees the same frames.
test('bends the leaf as it turns', async ({ page }) => {
  await page.clock.install();
  await show(page, 'interior');
  await page.locator('#turn').fill('21');
  await view(page, 'Open');
  await settled(page);
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.clock.runFor(16 - ((await page.evaluate(() => performance.now())) % 16));
  await page.keyboard.press('ArrowRight');
  await page.clock.runFor(16); // the first frame starts the turn
  await page.clock.runFor(350); // half of the 700 ms turn
  await expect(label(page)).toHaveText('pp. 44–45');
  await shot(page, 'mid-turn.png');
  await page.clock.runFor(1000);
  await shot(page, 'after-turn.png');
  // Back again: the same leaf, curling the other way so its fore-edge leads.
  await page.keyboard.press('ArrowLeft');
  await page.clock.runFor(16);
  await page.clock.runFor(350);
  await expect(label(page)).toHaveText('pp. 42–43');
  await shot(page, 'mid-turn-back.png');
});

// Flipping through: a leaf turned on the way to a target leaves ahead shows its pages too, not bare paper.
// The test hands out the animation frames itself: pdf.js needs the timers that a paused page clock would stop.
test('shows the pages of a leaf turned on the way to the target', async ({ page }) => {
  await page.addInitScript(() => {
    window.frames_ = [];
    window.requestAnimationFrame = (f) => window.frames_.push(f);
  });
  await show(page, 'interior');
  await page.locator('#turn').fill('21');
  await view(page, 'Open');
  await settled(page);
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight');
  await page.evaluate(() => {
    // Frames 48 ms apart, few as software WebGL is slow: four leaves of four frames at four times the speed
    // (the first frame only starts the turn), then half of the fifth leaf, pp. 50–51.
    for (let i = 0; i < 19; i++) window.frames_.splice(0).forEach((f) => f(1000 + 48 * i));
  });
  await expect(label(page)).toHaveText('pp. 62–63');
  await expect(page.locator('#scene')).toHaveAttribute('data-pages', 'done', { timeout: 15_000 }); // ten pages to render
  await shot(page, 'flip-mid-turn.png');
});

// Two turns asked for before the next frame run one animation, not two that each draw every frame.
test('runs one animation however fast the keys come', async ({ page }) => {
  await page.addInitScript(() => {
    window.frames_ = [];
    window.requestAnimationFrame = (f) => window.frames_.push(f);
  });
  await show(page, 'interior');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(label(page)).toHaveText('pp. 4–5');
  expect(await page.evaluate(() => window.frames_.length)).toBe(1);
});

// A held key's repeats queue at most four turns, so the book stops soon after the key is let go.
test('queues a held key only four turns ahead', async ({ page }) => {
  await page.addInitScript(() => {
    window.frames_ = [];
    window.requestAnimationFrame = (f) => window.frames_.push(f); // no frames: nothing turns meanwhile
  });
  await show(page, 'interior');
  for (let i = 0; i < 10; i++) await page.keyboard.down('ArrowRight'); // the first press, then nine repeats
  await page.keyboard.up('ArrowRight');
  await expect(label(page)).toHaveText('pp. 8–9');
  await page.keyboard.press('ArrowRight'); // a press of its own still queues
  await expect(label(page)).toHaveText('pp. 10–11');
});

// Each frame draws the scene once, also the frame that starts a turn, where the stacks, the leaf and the
// pages all change. Every draw starts with a clear.
test('draws the scene once a frame', async ({ page }) => {
  await page.addInitScript(() => {
    window.frames_ = [];
    window.requestAnimationFrame = (f) => window.frames_.push(f);
    window.draws_ = 0;
    const clear = WebGL2RenderingContext.prototype.clear;
    WebGL2RenderingContext.prototype.clear = function (...args) {
      window.draws_++;
      return clear.apply(this, args);
    };
  });
  await show(page, 'interior');
  await page.keyboard.press('ArrowRight');
  for (const t of [1000, 1016]) { // the frame that starts the turn, then one that moves the leaf
    // Counted in one go, as the draw queued by the frame runs: a page that finishes rendering later draws too.
    const draws = await page.evaluate(async (t) => {
      window.draws_ = 0;
      window.frames_.splice(0).forEach((f) => f(t));
      await Promise.resolve(); // after the frame's queued draw
      return window.draws_;
    }, t);
    expect(draws).toBe(1);
  }
});

// The slider, Home and End stop a turn: no leaf left turning over the spread jumped to.
test('stops a turn on a jump', async ({ page }) => {
  await page.addInitScript(() => {
    window.frames_ = [];
    window.requestAnimationFrame = (f) => window.frames_.push(f);
  });
  await show(page, 'interior');
  await page.keyboard.press('ArrowRight');
  await page.evaluate(() => window.frames_.splice(0).forEach((f) => f(1000))); // leaf 0 starts turning
  await page.locator('#turn').fill('21');
  await expect(label(page)).toHaveText('pp. 42–43');
  await expect(page.getByRole('button', { name: 'Spine', exact: true })).toBeDisabled(); // both stacks, open at 21
  expect(await page.evaluate(() => {
    window.frames_.splice(0).forEach((f) => f(1016)); // the loop's next frame finds no turn and stops
    return window.frames_.length;
  })).toBe(0);
});

// With "reduce motion" set, the keys and buttons go straight to the next spread, like the slider.
test('jumps instead of turning when motion is reduced', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    window.frames_ = [];
    window.requestAnimationFrame = (f) => window.frames_.push(f); // no frames: an animation would not move
  });
  await show(page, 'interior');
  await page.keyboard.press('ArrowRight');
  await expect(label(page)).toHaveText('pp. 2–3');
  await expect(page.getByRole('button', { name: 'Spine', exact: true })).toBeDisabled(); // open at once
  expect(await page.evaluate(() => window.frames_.length)).toBe(0);
});

// Enter held on a focused › clicks it on every repeat: those too queue at most four turns.
test('queues Enter held on the next button only four turns ahead', async ({ page }) => {
  await page.addInitScript(() => {
    window.frames_ = [];
    window.requestAnimationFrame = (f) => window.frames_.push(f); // no frames: nothing turns meanwhile
  });
  await show(page, 'interior');
  await page.locator('#next').focus();
  for (let i = 0; i < 10; i++) await page.keyboard.down('Enter'); // the first press, then nine repeats
  await page.keyboard.up('Enter');
  await expect(label(page)).toHaveText('pp. 8–9');
});

// A view picked mid-turn frames the book as it ends up, as the same view picked after the turn does.
test('frames a view picked mid-turn as the book ends up', async ({ page }) => {
  await page.addInitScript(() => {
    window.frames_ = [];
    window.requestAnimationFrame = (f) => window.frames_.push(f);
  });
  await show(page, 'interior');
  await page.keyboard.press('ArrowRight');
  await page.evaluate(() => window.frames_.splice(0).forEach((f) => f(1000))); // leaf 0 starts turning
  await view(page, 'Open');
  await page.evaluate(() => {
    for (let t = 1016; window.frames_.length; t += 16) window.frames_.splice(0).forEach((f) => f(t)); // to the end
  });
  await settled(page);
  // The book only, as in shot(): in headed Firefox another worker's window can take the hover off the Open
  // button between the two shots, which changes its border.
  const book = () => page.locator('#scene').screenshot({ style: '#views, #pager, #hint { visibility: hidden; }' });
  const picked = await book();
  await view(page, 'Front');
  await view(page, 'Open');
  await settled(page);
  expect(picked.equals(await book())).toBe(true);
});

// A one-leaf book: while its leaf turns no stack is drawn, and the views still work.
test('picks a view while the only leaf turns', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.frames_ = [];
    window.requestAnimationFrame = (f) => window.frames_.push(f);
  });
  await show(page, 'interior_2');
  await page.keyboard.press('ArrowRight');
  await page.evaluate(() => window.frames_.splice(0).forEach((f) => f(1000)));
  for (const name of ['Front', 'Spine', 'Back', 'Open']) await view(page, name);
  expect(errors).toEqual([]);
});

// Click a page to turn it, drag anywhere to rotate (PLAN.md section 7).
// Headed Firefox on Linux shares one X display between parallel workers: when another worker's window
// opens, this one can get a real pointer leave or move that undoes a synthetic hover or click. So in Firefox
// each pointer step is retried until it shows; a step that was undone left nothing behind to repeat. The other
// browsers run each step once, so a click that only works some of the time fails there.
const retried = (step) => (test.info().project.name === 'firefox' ? expect(step).toPass() : step());
const at = async (page, fx, fy) => {
  const { x, y, width, height } = await page.locator('#scene').boundingBox();
  return [x + width * fx, y + height * fy];
};
const cursor = (page) => page.locator('#scene').evaluate((c) => c.style.cursor);
const clickTurns = async (page, fx, to) =>
  retried(async () => {
    if ((await label(page).textContent()) !== to) await page.mouse.click(...(await at(page, fx, 0.5)));
    await expect(label(page)).toHaveText(to, { timeout: 1000 });
  });
const hover = async (page, fx, fy, want) =>
  retried(async () => {
    await page.mouse.move(...(await at(page, fx, fy)));
    expect(await cursor(page)).toBe(want);
  });

test('turns the page that is clicked, either way', async ({ page }) => {
  await show(page, 'interior');
  await expect(page.locator('#hint')).toBeVisible();
  await clickTurns(page, 0.5, 'pp. 2–3'); // page 1, square on in the middle of the view
  await expect(page.locator('#hint')).toBeHidden(); // turning once is enough to know how
  await view(page, 'Open');
  await clickTurns(page, 0.75, 'pp. 4–5'); // the right page
  await clickTurns(page, 0.25, 'pp. 2–3'); // the left page
});

// The first left page and the last right page: the only leaf on its side.
test('turns the only leaf on a side', async ({ page }) => {
  await show(page, 'interior');
  await page.locator('#turn').fill('1');
  await view(page, 'Open');
  await hover(page, 0.25, 0.5, 'pointer');
  await clickTurns(page, 0.26, 'p. 1');
  const leaves = Number(await page.locator('#turn').getAttribute('max'));
  await page.locator('#turn').fill(String(leaves - 1));
  await view(page, 'Open');
  await hover(page, 0.75, 0.5, 'pointer');
  await clickTurns(page, 0.74, `p. ${2 * leaves}`); // closed, back up
});

test('rotates on a drag, without turning, and ignores clicks off the pages', async ({ page }) => {
  await show(page, 'interior');
  const before = await page.locator('#scene').screenshot();
  await hover(page, 0.5, 0.5, 'pointer');
  const [x, y] = await at(page, 0.5, 0.5);
  await page.mouse.down();
  await page.mouse.move(x + 120, y, { steps: 6 });
  await page.mouse.up();
  await page.mouse.click(...(await at(page, 0.02, 0.02))); // the background
  await hover(page, 0.02, 0.5, 'grab');
  await expect(label(page)).toHaveText('p. 1');
  expect((await page.locator('#scene').screenshot()).equals(before)).toBe(false); // it rotated
});

// Over a page only the cursor changes: nothing on the book moves before the click (a lift was tried).
test('moves nothing on the book under the pointer', async ({ page }) => {
  await show(page, 'interior');
  await page.locator('#turn').fill('21');
  await view(page, 'Open');
  await settled(page);
  await page.addStyleTag({ content: '#views, #pager, #hint { visibility: hidden; }' });
  const still = await page.locator('#scene').screenshot();
  await hover(page, 0.75, 0.5, 'pointer');
  expect((await page.locator('#scene').screenshot()).equals(still)).toBe(true);
});

// A second finger makes a gesture (pinch or pan), never a click: lifting the first turns nothing.
test('turns no page on a two-finger tap', async ({ page }) => {
  await show(page, 'interior');
  await page.locator('#turn').fill('21');
  await view(page, 'Open');
  const touch = async (type, pointerId, fx) => {
    const [clientX, clientY] = await at(page, fx, 0.5);
    await page.locator('#scene').dispatchEvent(type, { pointerType: 'touch', pointerId, isPrimary: pointerId === 1, button: 0, clientX, clientY });
  };
  await touch('pointerdown', 1, 0.75);
  await touch('pointerdown', 2, 0.6);
  await touch('pointerup', 1, 0.75);
  await touch('pointerup', 2, 0.6);
  await expect(label(page)).toHaveText('pp. 42–43');
});

test('lets go of the grabbing hand when the browser cancels a press', async ({ page }) => {
  await show(page, 'interior');
  const [clientX, clientY] = await at(page, 0.02, 0.02); // the background
  await page.locator('#scene').dispatchEvent('pointerdown', { pointerType: 'mouse', button: 0, clientX, clientY });
  expect(await cursor(page)).toBe('grabbing');
  await page.locator('#scene').dispatchEvent('pointercancel', { pointerType: 'mouse', clientX, clientY });
  expect(await cursor(page)).toBe('grab');
});

// Zooming moves the book under a still pointer: what is under it is picked again.
test('picks the page again when the wheel zooms', async ({ page }) => {
  await show(page, 'interior');
  await page.locator('#turn').fill('21');
  await view(page, 'Open');
  await hover(page, 0.75, 0.5, 'pointer');
  await page.mouse.wheel(0, 2000); // out, until the book is clear of the pointer
  await expect.poll(() => cursor(page)).toBe('grab');
});
