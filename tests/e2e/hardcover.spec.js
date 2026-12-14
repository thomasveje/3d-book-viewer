import { test, expect } from '@playwright/test';
import { pick, shot, view } from './helpers.js';

// Fixtures from tests/fixtures/make_test_pdfs.py: case wraps for the 120-page A5 interior, 12.25 mm (right) and
// 18 mm spine, and the right one in front of the interior in one file.
const binding = (page) => page.getByRole('combobox', { name: 'Binding' });

test('takes a case wrap as a hardcover and checks its spine', async ({ page }) => {
  await page.goto('/');
  await pick(page, 'interior', 'cover_hardcover');
  await expect(binding(page)).toHaveValue('hardcover');
  await expect(page.locator('#binding-note')).toHaveText("Guessed from the cover's height: a case wrap, taller than the trim by its squares and wraps.");
  await expect(page.locator('#in-card')).toBeHidden();
  await expect(page.locator('#in-board')).toHaveValue('2.5');
  await expect(page.locator('#spine-designed')).toHaveText('12.25 mm');
  await expect(page.locator('#spine-expected')).toHaveText('12.25 mm (7.02 block + 2 × 0.117 flyleaf + 2 × 2.5 board)');
  await expect(page.locator('#spine-difference')).toHaveText('OK: cover spine matches (within ±0.5 mm)');
  await expect(page.locator('#cover-height')).toHaveText('OK: cover matches (within ±0.5 mm)');

  await page.locator('#in-allowance').fill('1');
  await expect(page.locator('#spine-expected')).toHaveText('13.25 mm (7.02 block + 2 × 0.117 flyleaf + 2 × 2.5 board + 1 allowance)');
  await expect(page.locator('#spine-difference')).toHaveText('Warning: cover spine 1 mm too narrow (over ±0.5 mm)');
  await page.locator('#in-square').fill('5'); // boards 4 mm taller than the cover leaves room for
  await expect(page.locator('#cover-height')).toHaveText('Error: cover 4 mm shorter than the boards (over ±1 mm)');

  await binding(page).selectOption('paperback');
  await expect(page.locator('#in-card')).toBeVisible();
  await expect(page.locator('#binding-note')).toHaveText('');
  await expect(page.locator('#cover-height')).toHaveText('Error: cover 36 mm taller than the trim (over ±1 mm)');
  await page.locator('#in-card').fill('0.4'); // the pick sticks through edits…
  await expect(binding(page)).toHaveValue('paperback');
  await pick(page, 'cover_hardcover_wrong_spine'); // …until another cover is loaded
  await expect(page.locator('#cover-name')).toHaveText('cover_hardcover_wrong_spine.pdf');
  await expect(binding(page)).toHaveValue('hardcover');
  await expect(page.locator('#binding-note')).toHaveText("Guessed from the cover's height: a case wrap, taller than the trim by its squares and wraps.");
});

test('remembers the case settings', async ({ page }) => {
  await page.goto('/');
  await pick(page, 'interior', 'cover_hardcover');
  await page.locator('#in-board').fill('3');
  await page.reload();
  await pick(page, 'interior', 'cover_hardcover');
  await expect(page.locator('#in-board')).toHaveValue('3');
  await page.getByRole('button', { name: 'Reset to defaults' }).click();
  await expect(page.locator('#in-board')).toHaveValue('2.5');
});

test('reports a case wrap with the wrong spine', async ({ page }) => {
  await page.goto('/');
  await pick(page, 'interior', 'cover_hardcover_wrong_spine');
  await expect(page.locator('#spine-difference')).toHaveText('Error: cover spine 5.75 mm too wide (over ±1 mm)');
  await page.getByRole('radio', { name: 'cover' }).check(); // (18 − 2 × 2.5 board) × 60 of 62 leaves, 2 flyleaves
  await expect(page.locator('#block')).toHaveText("12.58 mm in 3D, from the cover's spine (the paper gives 7.02 mm)");
  await page.locator('#in-board').fill('10'); // 18 mm leaves no room for 2 × 10 mm boards
  await expect(page.locator('#block')).toHaveText("7.02 mm (117 µm per sheet; the cover's spine is too narrow for the boards)");
});

test('takes a case wrap in front of the interior as a hardcover (case C)', async ({ page }) => {
  await page.goto('/');
  await pick(page, 'combined_hardcover');
  await expect(page.locator('#name')).toHaveText('combined_hardcover.pdf, pages 2–121');
  await expect(binding(page)).toHaveValue('hardcover');
  await expect(page.locator('#spine-difference')).toHaveText('OK: cover spine matches (within ±0.5 mm)');
});

test("doesn't offer hardcover for a cover with an inside spread", async ({ page }) => {
  await page.goto('/');
  await pick(page, 'interior', 'cover');
  await expect(binding(page)).toHaveValue('paperback');
  await expect(binding(page).locator('option[value=hardcover]')).toBeDisabled();
  await expect(page.locator('#binding-note')).toHaveText("This cover has an inside spread, so it is a paperback's: a hardcover's case wrap is one page.");
});

// The binding group's layout with the case fields. A panel uses system fonts, so like every baseline this
// one is made in the CI image (CLAUDE.md).
test('shows the case settings', async ({ page }) => {
  await page.goto('/');
  await pick(page, 'interior', 'cover_hardcover');
  await expect(page.locator('#binding')).toHaveScreenshot('hardcover-binding.png', { maxDiffPixels: 50 });
});

// The endpapers: a plain flyleaf between each board and the block, the pastedown plain on the board.
test('pages through the endpapers', async ({ page }) => {
  await page.goto('/');
  await pick(page, 'interior', 'cover_hardcover');
  const label = page.locator('#spread');
  await expect(label).toHaveText('Front cover');
  await page.locator('#turn').fill('1');
  await expect(label).toHaveText('Inside front cover · Endpaper');
  await page.locator('#turn').fill('2');
  await expect(label).toHaveText('Endpaper · p. 1');
  await binding(page).selectOption('paperback'); // the same leaves turned: none
  await expect(label).toHaveText('Inside front cover · p. 1');
  await binding(page).selectOption('hardcover'); // page 1 still on the right
  await expect(label).toHaveText('Endpaper · p. 1');
  await page.locator('#turn').fill('64'); // 60 leaves, 2 flyleaves, 2 boards
  await expect(label).toHaveText('Back cover');
  await page.locator('#turn').fill('63');
  await expect(label).toHaveText('Endpaper · Inside back cover');
});

test('shows the inside front cover and the flyleaf', async ({ page }) => {
  await page.goto('/');
  await pick(page, 'interior', 'cover_hardcover');
  await expect(page.locator('#scene')).toHaveAttribute('data-cover', 'done');
  await page.locator('#turn').fill('1');
  await view(page, 'Open');
  await expect(page.locator('#scene')).toHaveAttribute('data-pages', 'done');
  await shot(page, 'endpapers.png');
  await binding(page).selectOption('paperback'); // the same leaves turned: page 1 where the flyleaf was
  await expect(page.locator('#spread')).toHaveText('Inside front cover · p. 1');
  await expect(page.locator('#scene')).toHaveAttribute('data-pages', 'done');
  await shot(page, 'endpapers-to-paperback.png');
});

// The case round the block, closed: the boards stand past the pages by the square at head, tail and fore-edge,
// with the wrap round their edges, and the hinges sink into the joints beside the spine.
const cased = async (page) => {
  await page.goto('/');
  await pick(page, 'interior', 'cover_hardcover');
  await expect(page.locator('#scene')).toHaveAttribute('data-cover', 'done');
};

test('shows the front board', async ({ page }) => {
  await cased(page);
  await shot(page, 'hardcover-front.png');
});

test('shows the case spine with its hinges', async ({ page }) => {
  await cased(page);
  await view(page, 'Spine');
  await shot(page, 'hardcover-spine.png');
});

test('shows the back board', async ({ page }) => {
  await cased(page);
  await view(page, 'Back');
  await shot(page, 'hardcover-back.png');
});

// While a board turns it is on neither side, so the hinge beside it has no board to run to.
test('turns the boards', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.frames_ = [];
    window.requestAnimationFrame = (f) => window.frames_.push(f);
  });
  await cased(page);
  await page.locator('#in-square').fill('0'); // no turn-ins to draw
  await page.locator('#in-square').blur(); // the keys turn the book, not the field
  await page.keyboard.press('ArrowRight'); // the front board, from the closed book
  await page.evaluate(() => window.frames_.splice(0).forEach((f) => f(1000)));
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft'); // the back board, from the closed back
  await page.evaluate(() => window.frames_.splice(0).forEach((f) => f(1000)));
  expect(errors).toEqual([]);
});

// The front board most of the way up, from straight above: straight and board-sized, its hinge running to its
// joint. The page clock drives the frames, as in open.spec.js. (endpapers.png shows its inside once it lies open:
// the pastedown, and the turn-ins round it.)
const turnFront = async (page, ms) => {
  await page.clock.install();
  await cased(page);
  await view(page, 'Open');
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.clock.runFor(16 - ((await page.evaluate(() => performance.now())) % 16));
  await page.keyboard.press('ArrowRight');
  await page.clock.runFor(16); // the first frame starts the turn
  await page.clock.runFor(ms);
  await expect(page.locator('#spread')).toHaveText('Inside front cover · Endpaper');
};
test('turns the front board straight', async ({ page }) => {
  await turnFront(page, 250); // most of the way up
  await shot(page, 'board-turning.png');
});

// Past upright, its inside up: the turn-ins as wide as the square typed mid-turn.
test("follows the case on the turning board's inside", async ({ page }) => {
  await turnFront(page, 450);
  await page.locator('#in-square').fill('6');
  await page.clock.runFor(16);
  await shot(page, 'board-turning-edited.png');
});

// From above or below the spine (as block.spec.js looks at the head): the boards' squares and the wrap round
// their head or tail, its pale mark at each board's hinge end on the half toward the block.
const fromSpine = async (page, from, to) => {
  await view(page, 'Spine');
  const { x, y, width, height } = await page.locator('#scene').boundingBox();
  await page.mouse.move(x + width / 2, y + height * from);
  await page.mouse.down();
  await page.mouse.move(x + width / 2, y + height * to, { steps: 10 });
  await page.mouse.up();
};

test('shows the squares at the head', async ({ page }) => {
  await cased(page);
  await fromSpine(page, 0.2, 0.8);
  await shot(page, 'hardcover-head.png');
});

test('shows the squares at the tail', async ({ page }) => {
  await cased(page);
  await fromSpine(page, 0.8, 0.2);
  await shot(page, 'hardcover-tail.png');
});

// Closed at the back, both boards lie on the left, the front one at the bottom.
test('shows the head of the boards on the left', async ({ page }) => {
  await cased(page);
  await page.locator('#turn').fill('64');
  await expect(page.locator('#spread')).toHaveText('Back cover');
  await fromSpine(page, 0.2, 0.8);
  await shot(page, 'hardcover-head-left.png');
});

// The case wrap designed for an 18 mm spine on a block the paper makes 12.25 mm with its boards: wrapped round
// the block as it will be printed, its spine artwork (and its hinges') creeps onto the boards; drawn from the
// cover's spine (12.58 mm of block, as 'reports a case wrap with the wrong spine' says), it lands as designed
// (PLAN.md section 3).
const wrongCase = async (page, from) => {
  await page.goto('/');
  await pick(page, 'interior', 'cover_hardcover_wrong_spine');
  await expect(page.locator('#scene')).toHaveAttribute('data-cover', 'done');
  if (from === 'cover') {
    await page.getByRole('radio', { name: 'cover' }).check();
    await expect(page.locator('#block')).toHaveText("12.58 mm in 3D, from the cover's spine (the paper gives 7.02 mm)");
  }
};

test('shows a case spine designed for other paper creeping onto the front board', async ({ page }) => {
  await wrongCase(page, 'paper');
  await shot(page, 'wrong-case-front.png');
});

test('shows only the middle of a case spine designed for other paper', async ({ page }) => {
  await wrongCase(page, 'paper');
  await view(page, 'Spine');
  await shot(page, 'wrong-case-spine.png');
});

test('draws a hardcover as thick as its case says, when asked', async ({ page }) => {
  await wrongCase(page, 'cover');
  await expect(page.locator('#spine-difference')).toHaveAttribute('data-status', 'error'); // the check stays the paper's
  await shot(page, 'case-from-cover-front.png');
});

test("fits a case's spine designed for other paper when drawn from the cover", async ({ page }) => {
  await wrongCase(page, 'cover');
  await view(page, 'Spine');
  await shot(page, 'case-from-cover-spine.png');
});

// Open near the end, seen low from the tail and close up: the case is one stiff piece, its spine straight from
// one hinge to the other, the block's own spine curving free above it (a hollow back), not a strip folded into
// the gutter with the block.
test('keeps the case spine stiff under an open book', async ({ page }) => {
  await cased(page);
  await page.locator('#turn').fill('63');
  await expect(page.locator('#spread')).toHaveText('Endpaper · Inside back cover');
  await view(page, 'Open');
  const { x, y, width, height } = await page.locator('#scene').boundingBox();
  await page.mouse.move(x + width * 0.02, y + height * 0.5); // off the pages, so the press only rotates
  await page.mouse.down();
  await page.mouse.move(x + width * 0.02, y + height * 0.5 - 170, { steps: 8 });
  await page.mouse.up();
  await page.mouse.move(x + width / 2, y + height / 2);
  for (let i = 0; i < 9; i++) await page.mouse.wheel(0, -200);
  await shot(page, 'case-spine-open.png');
});
