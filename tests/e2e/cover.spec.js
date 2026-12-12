import { test, expect } from '@playwright/test';

// Fixtures from tests/fixtures/make_test_pdfs.py.
const pick = (page, input, name) => page.locator(input).setInputFiles(`tests/fixtures/out/${name}.pdf`);
const interior = async (page, name) => {
  await pick(page, '#file', name);
  await expect(page.locator('#name')).toHaveText(`${name}.pdf`);
};
// Hold every file read until the test calls window.release(), for what shows while a file is read.
const holdReads = (page) => page.addInitScript(() => {
  const read = Blob.prototype.arrayBuffer;
  Blob.prototype.arrayBuffer = function () { return new Promise((done) => { window.release = () => done(read.call(this)); }); };
});
const cover = async (page, name) => {
  await pick(page, '#cover-file', name);
  await expect(page.locator('#cover-name')).toHaveText(`${name}.pdf`);
};

test('adds, swaps and removes a cover without reloading the interior', async ({ page }) => {
  await page.goto('/');
  await interior(page, 'interior');
  await page.locator('#in-bleed').fill('2'); // the interior's own state survives the cover changes
  await expect(page.locator('#cover')).toBeHidden();

  await cover(page, 'cover');
  await expect(page.locator('#in-spine-ok')).toHaveValue('0.5');
  await expect(page.locator('#in-spine-warn')).toHaveValue('1');
  await expect(page.locator('#cover-pages')).toHaveText('2 (outside and inside)');
  await expect(page.locator('#cover-trim')).toHaveText('303.6 × 210 mm');
  await expect(page.locator('#cover-bleed')).toHaveText('3 mm (from the TrimBox)');
  await page.locator('#in-bleed').fill('3');
  await expect(page.locator('#spine-designed')).toHaveText('7.6 mm');
  await expect(page.locator('#spine-expected')).toHaveText('7.62 mm (7.02 block + 2 × 0.3 card)');
  await expect(page.locator('#spine-difference')).toHaveText('OK: cover spine 0.02 mm too narrow (within ±0.5 mm)');
  await expect(page.locator('#spine-difference')).toHaveAttribute('data-status', 'ok');
  await expect(page.locator('#cover-height')).toHaveText('OK: cover matches (within ±0.5 mm)');

  await cover(page, 'cover_wrong_spine');
  await expect(page.locator('#cover-pages')).toHaveText('1 (outside; the inside is plain)');
  await expect(page.locator('#spine-designed')).toHaveText('12 mm');
  await expect(page.locator('#spine-difference')).toHaveText('Error: cover spine 4.38 mm too wide (over ±1 mm)');
  await expect(page.locator('#spine-difference')).toHaveAttribute('data-status', 'error');

  await page.getByRole('button', { name: 'Remove cover' }).click();
  await expect(page.locator('#cover')).toBeHidden();
  await expect(page.locator('#cover-settings')).toBeHidden();
  await expect(page.locator('#cover-file')).toBeFocused();
  await expect(page.locator('#name')).toHaveText('interior.pdf');
  await expect(page.locator('#bleed')).toHaveText('3 mm (entered)'); // not reloaded: still the bleed typed
});

// The verdicts' colours and the section's layout, which the text checks don't see. A panel uses system fonts,
// so like every baseline this one is made in the CI image (CLAUDE.md), where they are the same.
test('shows the spine check in colour', async ({ page }) => {
  await page.goto('/');
  await interior(page, 'interior');
  await cover(page, 'cover_wrong_spine'); // spine an error, height OK
  await expect(page.locator('#cover')).toHaveScreenshot('cover-check.png', { maxDiffPixels: 50 });
});

test('keeps a cover loaded before the interior, and when the interior is replaced', async ({ page }) => {
  await page.goto('/');
  await cover(page, 'cover');
  await expect(page.locator('#cover-waiting')).toBeVisible();
  await expect(page.locator('#check')).toBeHidden();
  await interior(page, 'interior');
  await expect(page.locator('#cover-waiting')).toBeHidden();
  await expect(page.locator('#spine-difference')).toHaveAttribute('data-status', 'ok');
  await interior(page, 'interior_1000'); // a cover for 120 pages on 1000: far too narrow a spine
  await expect(page.locator('#cover-name')).toHaveText('cover.pdf');
  await expect(page.locator('#spine-difference')).toHaveText('Error: cover spine 51.5 mm too narrow (over ±1 mm)');
});

test('checks the spine again when paper, card or bleed change', async ({ page }) => {
  await page.goto('/');
  await interior(page, 'interior');
  await cover(page, 'cover');
  for (const id of ['#spine-difference', '#cover-height']) // a screen reader hears the verdict change
    await expect(page.locator(id)).toHaveAttribute('aria-live', 'polite');
  await page.locator('#in-caliper').fill('125'); // 60 × 0.125 + 0.6 = 8.1 mm
  await expect(page.locator('#spine-difference')).toHaveText('OK: cover spine 0.5 mm too narrow (within ±0.5 mm)');
  await page.locator('#in-card').fill('0.6'); // 7.5 + 1.2 = 8.7 mm
  await expect(page.locator('#spine-difference')).toHaveText('Error: cover spine 1.1 mm too narrow (over ±1 mm)');
  await page.locator('#in-card').fill('0.4'); // 7.5 + 0.8 = 8.3 mm
  await expect(page.locator('#spine-difference')).toHaveAttribute('data-status', 'warn');
  await page.locator('#in-cover-bleed').fill('0'); // the whole page is cover: 309.6 − 296 = 13.6 mm
  await expect(page.locator('#spine-designed')).toHaveText('13.6 mm');
  await expect(page.locator('#cover-bleed')).toHaveText('0 mm (entered)');
});

test("checks against the printer's own tolerance, and remembers it", async ({ page }) => {
  await page.goto('/');
  await interior(page, 'interior');
  await cover(page, 'cover_tall'); // 4 mm taller than the trim
  await expect(page.locator('#cover-height')).toHaveText('Error: cover 4 mm taller than the trim (over ±1 mm)');
  await page.locator('#in-spine-warn').fill('5');
  await expect(page.locator('#cover-height')).toHaveText('Warning: cover 4 mm taller than the trim (over ±0.5 mm)');
  await page.locator('#in-spine-ok').fill('4');
  await expect(page.locator('#cover-height')).toHaveText('OK: cover 4 mm taller than the trim (within ±4 mm)');
  await page.locator('#in-spine-ok').fill('6'); // more than the warning limit: not taken
  await expect(page.locator('#cover-height')).toHaveAttribute('data-status', 'ok');
  await expect(page.locator('#in-spine-ok')).toHaveAttribute('aria-invalid', 'true'); // shown as not in use
  await expect(page.locator('#in-spine-warn')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#in-spine-ok')).toHaveCSS('outline-color', 'rgb(176, 42, 28)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('#in-spine-ok')).toHaveCSS('outline-color', 'rgb(255, 123, 107)'); // readable on dark
  await page.emulateMedia({ colorScheme: 'light' });
  await page.reload();
  await expect(page.locator('#in-spine-ok')).toHaveValue('4');
  await expect(page.locator('#in-spine-warn')).toHaveValue('5');
  await interior(page, 'interior');
  await cover(page, 'cover_tall');
  await expect(page.locator('#cover-height')).toHaveText('OK: cover 4 mm taller than the trim (within ±4 mm)');
  await page.locator('#in-spine-warn').fill('3'); // crossed again: reset clears the mark
  await page.locator('#reset-settings').click();
  await expect(page.locator('#in-spine-ok')).toHaveValue('0.5');
  await expect(page.locator('#in-spine-warn')).toHaveValue('1');
  await expect(page.locator('#in-spine-ok')).toHaveAttribute('aria-invalid', 'false');
  await expect(page.locator('#in-spine-warn')).toHaveAttribute('aria-invalid', 'false');
  await expect(page.locator('#cover-height')).toHaveText('Error: cover 4 mm taller than the trim (over ±1 mm)');
});

// The verdicts are live regions: rewriting the same text would have a screen reader say it again on every turn.
test('leaves the verdicts untouched while a page turns', async ({ page }) => {
  await page.goto('/');
  await interior(page, 'interior');
  await cover(page, 'cover');
  await page.evaluate(() => {
    window.mutations = 0;
    const observer = new MutationObserver((m) => { window.mutations += m.length; });
    for (const id of ['spine-difference', 'cover-height']) observer.observe(document.getElementById(id), { childList: true, characterData: true, subtree: true });
  });
  const spread = await page.locator('#spread').textContent();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#spread')).not.toHaveText(spread); // the turn has ended: update() ran
  expect(await page.evaluate(() => window.mutations)).toBe(0);
});

test('flags a cover of the wrong height and one without a TrimBox', async ({ page }) => {
  await page.goto('/');
  await interior(page, 'interior');
  await cover(page, 'cover_tall');
  await expect(page.locator('#cover-height')).toHaveText('Error: cover 4 mm taller than the trim (over ±1 mm)');
  await expect(page.locator('#cover-height')).toHaveAttribute('data-status', 'error');
  await cover(page, 'cover_no_trimbox');
  await expect(page.locator('#cover-bleed')).toHaveText('3 mm (default, no TrimBox read)');
  await cover(page, 'cover_inside_no_bleed'); // page 2 has no bleed: measured on its own, it is the same size
  await expect(page.locator('#cover-pages')).toHaveText('2 (outside and inside)');
  await expect(page.locator('#cover-pages')).toHaveAttribute('data-status', '');
  await page.locator('#in-cover-bleed').fill('3'); // page 1's bleed, typed: page 2 keeps its own, none
  await expect(page.locator('#cover-pages')).toHaveText('2 (outside and inside)');
  await expect(page.locator('#cover-pages')).toHaveAttribute('data-status', '');
  await cover(page, 'cover_inside_no_bleed_no_trimbox'); // the 3 mm default on both pages: their trims differ
  await expect(page.locator('#cover-pages')).toHaveText('2 (outside and inside; the inside is 297.6 × 204 mm)');
  await expect(page.locator('#cover-pages')).toHaveAttribute('data-status', 'warn');
});

test('says a cover narrower than two pages has no spine', async ({ page }) => {
  await page.goto('/');
  await interior(page, 'interior');
  await cover(page, 'interior_2'); // two A5 pages: each one page wide, so no room for a spine
  await expect(page.locator('#spine-designed')).toHaveText('none: the cover is narrower than two pages');
  await expect(page.locator('#spine-difference')).toHaveText('Error: the cover has no room for a spine');
  await expect(page.locator('#spine-difference')).toHaveAttribute('data-status', 'error');
});

test('refuses a file that is not a cover and keeps the cover shown', async ({ page }) => {
  await page.goto('/');
  await interior(page, 'interior');
  await cover(page, 'cover');
  await pick(page, '#cover-file', 'cover_three_pages');
  await expect(page.locator('#cover-status')).toHaveText('Could not read cover_three_pages.pdf as a cover. A cover file has one or two pages; this one has 3. Open an interior, or a cover and interior in one file, as the interior. cover.pdf is kept.');
  await expect(page.locator('#cover-status')).toHaveAttribute('data-status', 'error');
  await expect(page.locator('#cover-name')).toHaveText('cover.pdf');
});

test('says a cover could not be rendered until it renders afresh', async ({ page }) => {
  await page.goto('/');
  await interior(page, 'interior');
  await cover(page, 'cover');
  await expect(page.locator('#scene')).toHaveAttribute('data-cover', 'done');
  await page.evaluate(() => { // the next 2D canvas is refused, once: the cover's outside fails
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      if (type !== '2d') return getContext.call(this, type, ...rest);
      HTMLCanvasElement.prototype.getContext = getContext;
      return null;
    };
  });
  await page.locator('#in-cover-bleed').fill('2');
  await expect(page.locator('#cover-status')).toHaveText('Could not render cover.pdf: no 2D canvas');
  await expect(page.locator('#cover-status')).toHaveAttribute('data-status', 'error');
  await page.locator('#in-cover-bleed').fill('3');
  await expect(page.locator('#scene')).toHaveAttribute('data-cover', 'done');
  await expect(page.locator('#cover-status')).toBeEmpty();
  await expect(page.locator('#cover-status')).not.toHaveAttribute('data-status', 'error');
});

test('shows a cover being read as progress, not as an error', async ({ page }) => {
  await holdReads(page);
  await page.goto('/');
  await pick(page, '#cover-file', 'cover');
  await expect(page.locator('#cover-status')).toHaveText('Reading cover.pdf…');
  await expect(page.locator('#cover-status')).not.toHaveAttribute('data-status', 'error');
  await page.evaluate(() => window.release());
  await expect(page.locator('#cover-name')).toHaveText('cover.pdf');
});

test('drops a cover removed while it is still being read', async ({ page }) => {
  await holdReads(page);
  await page.goto('/');
  await pick(page, '#cover-file', 'cover');
  await page.evaluate(() => window.release());
  await expect(page.locator('#cover-name')).toHaveText('cover.pdf');
  await pick(page, '#cover-file', 'cover_wrong_spine');
  await expect(page.locator('#cover-status')).toHaveText('Reading cover_wrong_spine.pdf…');
  await page.getByRole('button', { name: 'Remove cover' }).click();
  await page.evaluate(() => window.release());
  await page.waitForTimeout(1000); // the read ends unseen: nothing to wait for but time
  await expect(page.locator('#cover')).toBeHidden();
  await expect(page.locator('#cover-status')).toBeEmpty();
});

test('takes a cover dropped on its own box', async ({ page }) => {
  await page.goto('/');
  await interior(page, 'interior');
  const dataTransfer = await page.evaluateHandle(async (url) => {
    const dt = new DataTransfer();
    dt.items.add(new File([await (await fetch(url)).blob()], 'dropped.pdf', { type: 'application/pdf' }));
    return dt;
  }, 'data:application/pdf;base64,' + (await import('node:fs')).readFileSync('tests/fixtures/out/cover.pdf').toString('base64'));
  await page.dispatchEvent('#cover-drop', 'drop', { dataTransfer });
  await expect(page.locator('#cover-name')).toHaveText('dropped.pdf');
  await expect(page.locator('#name')).toHaveText('interior.pdf');
});
