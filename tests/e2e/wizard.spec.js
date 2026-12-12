import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// The setup wizard (M5, PLAN.md section 2), with fixtures from tests/fixtures/make_test_pdfs.py.
const wizard = (page) => page.locator('#wizard');
const title = (page) => page.locator('#wizard-title');
const next = (page) => page.getByRole('button', { name: 'Next', exact: true });
const drop = async (page, ...names) => {
  await page.locator('#file').setInputFiles(names.map((n) => `tests/fixtures/out/${n}.pdf`));
  await expect(page.locator('#drop')).toHaveAttribute('data-state', 'done');
};
// Tall enough that no step scrolls: Firefox fades a scrollbar in and out, which no screenshot holds still.
test.use({ viewport: { width: 1280, height: 1400 } });
const SHOT = { maxDiffPixels: 50 };
const step = (page, n) => expect(title(page)).toHaveText(new RegExp(`^Setup, ${n} of 5: `));

// Every fixture case is classified and flagged (PLAN.md section 10, M5's done criterion).
for (const [names, text, flag] of [
  [['interior', 'cover'], 'Interior and cover (case A).', null],
  [['cover', 'interior'], 'Interior and cover (case A).', null], // in any order
  [['interior'], 'Interior only (case B): shown without a cover, page 1 on the front.', null],
  [['combined'], 'Cover and interior in one file (case C).', null],
  [['combined_outside_only'], 'Cover and interior in one file (case C).', null],
  [['interior_odd'], 'Interior only (case B): shown without a cover, page 1 on the front.', ['#pages', '121 (odd: the last leaf has a blank back)']],
  [['interior_mixed'], 'Interior only (case B): shown without a cover, page 1 on the front.', ['#trim', '148 × 210 mm, A5; page 7 is another size (mixed page sizes)']],
  [['cover'], 'A cover only: add the interior to see the book.', null],
]) {
  test(`classifies ${names.join(' + ')}`, async ({ page }) => {
    await page.goto('/');
    await drop(page, ...names);
    await expect(wizard(page)).toBeVisible(); // the first files of a visit
    await step(page, 1);
    await expect(page.locator('#wizard-case')).toHaveText(text);
    await next(page).click();
    await step(page, 2);
    if (flag) await expect(page.locator(`#wizard-body ${flag[0]}`)).toHaveText(flag[1]);
  });
}

test('asks about two files that make no book together', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'interior', 'interior_odd');
  await expect(page.locator('#wizard-case')).toHaveText('These files make no book together: say what each one is.');
  const odd = page.getByRole('combobox', { name: 'interior_odd.pdf is' });
  await expect(odd.locator('option[value=cover]')).toBeDisabled(); // 121 pages: not a cover file
  await expect(odd.locator('option[value=combined]')).toBeDisabled(); // it starts with no cover spread
});

test('reads only the first two of more files', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'interior', 'cover', 'interior_odd');
  await expect(page.locator('#status')).toHaveText('Only the first two of 3 files were read: a book is one or two PDFs.');
  await expect(page.locator('#wizard-list select')).toHaveCount(2);
});

test('says so when more than two files are dropped', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async (urls) => {
    const dt = new DataTransfer();
    for (const [name, url] of urls) dt.items.add(new File([await (await fetch(url)).blob()], name, { type: 'application/pdf' }));
    document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    dt.items.clear(); // as a browser empties a drop's files once its event is over
  }, ['interior', 'cover', 'interior_odd'].map((n) => [`${n}.pdf`, 'data:application/pdf;base64,' + readFileSync(`tests/fixtures/out/${n}.pdf`).toString('base64')]));
  await expect(page.locator('#status')).toHaveText('Only the first two of 3 files were read: a book is one or two PDFs.');
});

test('opens again only when the files change what the book is made of', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'interior');
  await page.getByRole('button', { name: 'Skip: use detected + defaults' }).click();
  await expect(wizard(page)).toBeHidden();
  await drop(page, 'interior_odd'); // another interior: straight in
  await expect(page.locator('#name')).toHaveText('interior_odd.pdf');
  await expect(wizard(page)).toBeHidden();
  await drop(page, 'cover'); // a cover joins: case B becomes A
  await expect(wizard(page)).toBeVisible();
  await expect(page.locator('#wizard-case')).toHaveText('Interior and cover (case A).');
  await page.keyboard.press('Escape'); // closes like Skip
  await expect(wizard(page)).toBeHidden();
  await expect(page.locator('#files-text')).toHaveText('Interior and cover (case A).');
  await page.getByRole('button', { name: 'Setup…' }).click(); // reopens on step 1
  await step(page, 1);
});

test('walks through the five steps, each showing the panel', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'interior', 'cover');
  await expect(wizard(page)).toHaveScreenshot('step-1.png', SHOT);
  await next(page).click();
  await step(page, 2);
  await expect(page.locator('#wizard-body #trim')).toHaveText('148 × 210 mm, A5');
  await expect(page.locator('#wizard-body #in-trim')).toBeFocused(); // the step's first field
  await expect(wizard(page)).toHaveScreenshot('step-2.png', SHOT);
  await next(page).click();
  await step(page, 3);
  await page.locator('#in-card').fill('0.4');
  await page.keyboard.press('Enter'); // Enter is Next
  await step(page, 4);
  await page.locator('#in-paper').selectOption({ label: 'Book paper, 80 g/m² at volume 1.5' });
  await expect(page.locator('#wizard-body #block')).toHaveText('7.2 mm (120 µm per sheet)');
  await expect(wizard(page)).toHaveScreenshot('step-4.png', SHOT);
  await next(page).click();
  await step(page, 5);
  await expect(page.locator('#wizard-body #spine-difference')).toHaveText('OK: cover spine 0.4 mm too narrow (within ±0.5 mm)');
  await expect(wizard(page)).toHaveScreenshot('step-5.png', SHOT);
  await page.locator('#wizard-back').click();
  await step(page, 4);
  await next(page).click();
  await page.getByRole('button', { name: 'Show the book' }).click();
  await expect(wizard(page)).toBeHidden();
  // The sections are back in the panel, with what was set in the wizard.
  await expect(page.locator('aside #binding #in-card')).toHaveValue('0.4');
  await expect(page.locator('aside #result #block')).toHaveText('7.2 mm (120 µm per sheet)');
});

test('keeps the title and buttons in view on a short window', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/');
  await drop(page, 'interior', 'cover');
  await next(page).click();
  await step(page, 2); // the longest step: its sections scroll, the title and the buttons stay
  await expect(title(page)).toBeInViewport({ ratio: 1 });
  await expect(next(page)).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#wizard-skip')).toBeInViewport({ ratio: 1 });
});

test('keeps focus in the wizard when its Remove cover is used', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'interior', 'cover');
  await next(page).click();
  await step(page, 2);
  await page.getByRole('button', { name: 'Remove cover' }).click();
  await expect(next(page)).toBeFocused();
});

test('says binding needs a cover when there is none', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'interior');
  await next(page).click();
  await next(page).click();
  await step(page, 3);
  await expect(page.locator('#wizard-unbound')).toBeVisible();
  await expect(page.locator('#binding')).toBeHidden();
  await expect(wizard(page)).toHaveScreenshot('step-3-no-cover.png', SHOT);
  await next(page).click();
  await expect(page.locator('#wizard-no-block')).toBeHidden(); // an interior: its paper shows
});

test('says paper needs an interior when there is none', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'cover');
  for (let n = 0; n < 3; n++) await next(page).click();
  await step(page, 4);
  await expect(page.locator('#wizard-no-block')).toBeVisible();
  await expect(page.locator('#paper')).toBeHidden();
  await expect(wizard(page)).toHaveScreenshot('step-4-no-interior.png', SHOT);
});

test('leaves a removed cover out of step 1', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'interior', 'cover');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Remove cover' }).click();
  await page.getByRole('button', { name: 'Setup…' }).click();
  await expect(page.locator('#wizard-list select')).toHaveCount(1);
  await expect(page.getByRole('combobox', { name: 'interior.pdf is' })).toHaveValue('interior');
  await page.keyboard.press('Escape');
  await drop(page, 'cover'); // a cover alone, then removed: no file of that drop is left, the book still is
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Remove cover' }).click();
  await expect(page.getByRole('button', { name: 'Setup…' })).toBeVisible();
});

test('lists a combined file without its cover as the interior', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'combined');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Remove cover' }).click();
  await page.getByRole('button', { name: 'Setup…' }).click();
  await expect(page.getByRole('combobox', { name: 'combined.pdf is' })).toHaveValue('interior');
  await expect(page.locator('#wizard-case')).toHaveText('Interior only (case B): shown without a cover, page 1 on the front.');
});

test('drops a page error with the book a role change removes', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'interior_2');
  await page.keyboard.press('Escape');
  await expect(page.locator('#scene')).toHaveAttribute('data-pages', 'done');
  await page.evaluate(() => { // the next 2D canvas is refused, once: a page of the book fails
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      if (type !== '2d') return getContext.call(this, type, ...rest);
      HTMLCanvasElement.prototype.getContext = getContext;
      return null;
    };
  });
  await page.locator('#in-bleed').fill('2');
  await expect(page.locator('#status')).toContainText('Could not render page');
  await page.getByRole('button', { name: 'Setup…' }).click();
  await page.getByRole('combobox', { name: 'interior_2.pdf is' }).selectOption('cover'); // no book any more
  await expect(page.locator('#status')).toBeEmpty();
});

test('changes a file\'s role in step 1', async ({ page }) => {
  await page.goto('/');
  await drop(page, 'combined');
  await expect(page.locator('#cover-name')).toHaveText('combined.pdf, pages 1–2');
  const role = page.getByRole('combobox', { name: 'combined.pdf is' });
  await role.focus();
  await role.selectOption('interior'); // all pages the interior
  await expect(role).toBeFocused(); // the select is not rebuilt under the keyboard
  await expect(page.locator('#name')).toHaveText('combined.pdf');
  await expect(page.locator('#cover')).toBeHidden(); // its cover pages are not a cover any more
  await expect(page.locator('#wizard-case')).toHaveText('Interior only (case B): shown without a cover, page 1 on the front.');
  await page.getByRole('combobox', { name: 'combined.pdf is' }).selectOption('combined'); // and back
  await expect(page.locator('#cover-name')).toHaveText('combined.pdf, pages 1–2');
});
