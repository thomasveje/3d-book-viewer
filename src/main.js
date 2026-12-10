// Entry point. The viewer is built up milestone by milestone (docs/PLAN.md section 10).
import * as pdfjs from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { readCover, readInterior } from './pdf/read.js';
import { renderPage } from './pdf/render.js';
import { pageCache } from './pages.js';
import { leafShade, stacks } from './geometry.js';
import { createScene } from './scene.js';
import { coverPageBleed, spineCheck, spineStatus } from './cover.js';
import { blockThickness, caliper, DEFAULTS, detectBleed, faces, pageBleed, pagesNear, sheets, spreadLabel, trimSize } from './book.js';

pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
// Files pdf.js fetches while rendering, from our own site (copied there by vite.config.js), never a CDN.
// Fonts a PDF doesn't embed use pdf.js's own substitutes, not the system's, so they look the same everywhere.
const asset = (dir) => new URL(`pdfjs/${dir}/`, document.baseURI).href;
const PDFJS_ASSETS = { useSystemFonts: false, wasmUrl: asset('wasm'), cMapUrl: asset('cmaps'), iccUrl: asset('iccs'), standardFontDataUrl: asset('standard_fonts') };

const $ = (id) => document.getElementById(id);
// Text for a live region: written only when it changes, or a screen reader says it again on every update().
const say = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };
// The maths is exact; this is where numbers get rounded, to 0.1 mm for sizes and 0.01 mm for bleed.
const fmt = (v, digits = 1) => v.toLocaleString('en', { maximumFractionDigits: digits });
const round = (v, digits) => Math.round(v * 10 ** digits) / 10 ** digits;
// The bleed shared by all four edges at 0.01 mm, or null when they differ.
const evenBleed = (b) => {
  const e = [b.left, b.right, b.top, b.bottom].map((v) => round(v, 2));
  return e.every((v) => v === e[0]) ? e[0] : null;
};

let scene = null;
try {
  scene = createScene($('scene'));
} catch (e) {
  console.warn('No 3D view:', e.message);
  $('scene').hidden = true;
  $('viewer').append('The 3D view needs WebGL2, which this browser does not offer.');
}

// The one app state (PLAN.md section 8). Change it, then call update().
const state = {
  name: '',
  book: null, // { doc, pages, view, trimBoxes, bleed }; doc is the open pdf.js document, bleed page 1's
  cover: null, // { name, doc, pages, view, trimBoxes, bleed }, as book; loaded before, with or after the interior
  card: DEFAULTS.card, // mm, last valid value
  caliper: caliper(DEFAULTS.grammage, DEFAULTS.volume), // last valid value, µm; inputs may be empty while retyping
  status: '',
  coverStatus: '', // the cover being read, or why a file was refused as a cover
  coverRefused: false, // coverStatus is a refusal, shown as an error
  pagesError: '', // why a page could not be rendered; shown until the pages are rendered afresh
  k: 0, // leaves turned: 0 = closed front up, sheets = closed back up (PLAN.md section 5)
  target: 0, // the k paging is heading for, shown in the bar; leaves turn one at a time until k gets there
  turn: null, // the leaf turning now: { leaf, forward, p } with p the share of the turn done, 0 → 1
  turned: false, // a page has been turned: the hint on how to turn pages has done its job
  loading: 0, // only the most recent load may change the state
  coverLoading: 0, // the same for covers
};

// "3 mm (from the TrimBox)" or per edge.
function bleedText(bleed) {
  const even = evenBleed(bleed);
  const amount = even !== null
    ? `${fmt(even, 2)} mm`
    : `left ${fmt(bleed.left, 2)}, right ${fmt(bleed.right, 2)}, top ${fmt(bleed.top, 2)}, bottom ${fmt(bleed.bottom, 2)} mm`;
  const source = bleed.edited ? 'entered' : bleed.detected ? 'from the TrimBox' : 'default, no TrimBox read';
  return `${amount} (${source})`;
}
const VERDICT = { ok: 'OK', warn: 'Warning', error: 'Error' };
const LIMIT = { ok: `within ±${DEFAULTS.spineOk} mm`, warn: `over ±${DEFAULTS.spineOk} mm`, error: `over ±${DEFAULTS.spineWarn} mm` };
// "Error: cover spine 4.38 mm too wide (over ±1 mm)", or a height with "taller" and "shorter".
function verdict(difference, what, more, less) {
  const status = spineStatus(difference);
  const d = round(difference, 2);
  const off = d ? `${what} ${fmt(Math.abs(d), 2)} mm ${d > 0 ? more : less}` : `${what} matches`;
  return { status, text: `${VERDICT[status]}: ${off} (${LIMIT[status]})` };
}

// The cover and, with an interior, its spine check (PLAN.md section 3).
function showCover() {
  const { cover, book } = state;
  say('cover-status', state.coverStatus);
  $('cover-status').dataset.status = state.coverRefused ? 'error' : '';
  $('cover').hidden = $('cover-settings').hidden = !cover;
  if (!cover) return;
  const ct = trimSize(cover.view, cover.bleed);
  $('cover-name').textContent = cover.name;
  const inside = cover.insideView && trimSize(cover.insideView, coverPageBleed(cover, 2));
  const same = inside && Math.abs(inside.width - ct.width) < 0.05 && Math.abs(inside.height - ct.height) < 0.05;
  $('cover-pages').textContent = !inside ? '1 (outside; the inside is plain)'
    : same ? '2 (outside and inside)' : `2 (outside and inside; the inside is ${fmt(inside.width)} × ${fmt(inside.height)} mm)`;
  $('cover-pages').dataset.status = !inside || same ? '' : 'warn'; // mixed page sizes
  $('cover-trim').textContent = `${fmt(ct.width)} × ${fmt(ct.height)} mm`;
  $('cover-bleed').textContent = bleedText(cover.bleed);
  $('cover-waiting').hidden = !!book;
  $('check').hidden = !book;
  if (!book) return;
  const trim = trimSize(book.view, book.bleed);
  const c = spineCheck(ct, trim, book.pages, state.caliper, state.card);
  $('spine-designed').textContent = c.designed > 0 ? `${fmt(c.designed, 2)} mm` : 'none: the cover is narrower than two pages';
  $('spine-expected').textContent = `${fmt(c.expected, 2)} mm (${fmt(blockThickness(book.pages, state.caliper), 2)} block + 2 × ${fmt(state.card, 2)} card)`;
  const spine = c.designed > 0 ? verdict(c.difference, 'cover spine', 'too wide', 'too narrow')
    : { status: 'error', text: 'Error: the cover has no room for a spine' }; // a difference would mean nothing
  say('spine-difference', spine.text);
  $('spine-difference').dataset.status = spine.status;
  const height = verdict(c.heightDifference, 'cover', 'taller than the trim', 'shorter than the trim');
  say('cover-height', height.text);
  $('cover-height').dataset.status = height.status;
}

// Show the state. Inputs are written by load() and the handlers, not here, so typing isn't overwritten; the
// slider excepted, which follows the leaves turned by the keys and buttons.
function update() {
  const { book } = state;
  say('status', state.status || state.pagesError);
  $('result').hidden = $('settings').hidden = !book;
  $('views').hidden = $('pager').hidden = !book || !scene;
  $('hint').hidden = !book || !scene || state.turned;
  showCover();
  if (!book) {
    scene?.setLeaf(null);
    return scene?.setBook(null);
  }
  const { pages, view, bleed } = book;
  const trim = trimSize(view, bleed);
  $('name').textContent = state.name;
  $('pages').textContent = pages % 2 ? `${pages} (odd: the last leaf has a blank back)` : pages;
  $('trim').textContent = `${fmt(trim.width)} × ${fmt(trim.height)} mm`;
  $('bleed').textContent = bleedText(bleed);
  $('sheets').textContent = sheets(pages);
  const thickness = blockThickness(pages, state.caliper);
  $('block').textContent = `${fmt(thickness, 2)} mm (${fmt(state.caliper)} µm per sheet)`;
  const leaves = sheets(pages);
  $('turn').max = leaves;
  $('turn').value = state.target;
  $('spread').textContent = spreadLabel(state.target, pages);
  $('turn').setAttribute('aria-valuetext', $('spread').textContent); // screen readers say the pages, not the leaf count
  $('prev').disabled = state.target === 0;
  $('next').disabled = state.target === leaves;
  drawBook();
}

// The book in the scene: two stacks, and the leaf between them while one turns.
function drawBook() {
  if (!scene) return;
  const { pages, view, bleed } = state.book;
  const trim = trimSize(view, bleed);
  const leaves = sheets(pages);
  const sheet = state.caliper / 1000; // mm
  // The views frame the book as it lies at the target, so a view picked mid-turn fits once the leaves land;
  // Spine is disabled by those stacks, the rule presets uses: no spine preset while both stacks are there.
  const end = stacks(trim, leaves, sheet, state.target);
  $('views').querySelector('[data-view=spine]').disabled = Boolean(end.left && end.right);
  const leaf = loose();
  const b = leaf ? stacks(trim, leaves - 1, sheet, leaf.leaf) : stacks(trim, leaves, sheet, state.k);
  scene.setBook(b, end, Boolean(leaf || (b.left && b.right))); // a turn opens the book, if only partly
  drawLeaf();
}

// The loose leaf alone: each frame of a turn moves the leaf, and the stacks only bend to the gutter.
function drawLeaf() {
  const leaf = loose();
  if (!leaf) return scene.setLeaf(null);
  const { book } = state;
  const trim = trimSize(book.view, book.bleed);
  const leaves = sheets(book.pages);
  const sheet = state.caliper / 1000; // mm
  scene.setLeaf({ t: leaf.t, trim, sheet, back: leaf.back, shade: leafShade(leaf.leaf, leaves, leaf.t) });
}

// The leaf off its stack, { leaf, t, back } (geometry.js leafCurve; back for a turn back to the right), or
// null: the one turning, if any.
function loose() {
  const { turn } = state;
  if (!turn) return null;
  const t = ease(turn.p);
  return { leaf: turn.leaf, t: turn.forward ? t : 1 - t, back: !turn.forward };
}

// Pages are rendered on demand into a cache of textures (PLAN.md section 4), cropped for the current bleed.
// The cache is cleared when the file or the bleed changes, which cancels the render in progress, so typing a
// bleed doesn't queue a render per keystroke.
const cache = scene && pageCache({
  render: async (n, signal) => scene.texture(await renderPage(state.book.doc, n, pageBleed(state.book, n), signal)),
  dispose: (texture) => texture.dispose(),
  ready: showPages,
  failed: (n, e) => {
    // Said in the panel: bare paper alone would look like a book whose pages are blank.
    state.pagesError ||= `Could not render page ${n}: ${e.message}`; // the first: pages render most important first
    update();
    showPages();
  },
});

// Which page each face shows now (book.js faces).
function facesNow() {
  const leaf = loose();
  return leaf ? faces(leaf.leaf, state.book.pages, leaf.leaf + 1) : faces(state.k, state.book.pages);
}

// Put whatever is rendered on the book; the rest stays bare paper until it arrives.
function showPages() {
  const f = facesNow();
  scene.setPages(Object.fromEntries(Object.entries(f).map(([face, n]) => [face, n && cache.get(n)])));
  $('scene').dataset.pages = state.pagesError ? 'failed' : cache.pending().length ? 'rendering' : 'done'; // for tests
}

// Ask for the pages in view and the ones around them, then show what is ready.
function wantPages() {
  const f = facesNow();
  cache.want([...Object.values(f), ...pagesNear(state.target, state.book.pages)].filter(Boolean)); // repeats are harmless
  showPages();
}

// Start rendering the pages afresh, for a new file or bleed.
function renderPages() {
  if (!scene || !state.book) return;
  if (state.pagesError) {
    state.pagesError = '';
    update(); // takes the error off the panel; the scene draws at the end of the task, without the textures clear() frees
  }
  cache.clear();
  wantPages();
}

// Paging. A turn takes TURN_MS; while more turns are queued each runs faster, up to four times, so holding
// → flips through the book. The camera stays where it is. Only reachable with a book and a scene: the bar is
// hidden otherwise and the key handler checks.
const TURN_MS = 700;
const ease = (p) => p * p * (3 - 2 * p); // starts and ends gently
let last = null; // time of the previous animation frame, null when not animating
let raf = 0; // the animation frame asked for, 0 when none: one animation however fast the keys come

// Turn leaves one at a time until k reaches k + `by` (clamped to the book).
function turnBy(by) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return jumpTo(state.target + by); // no animation asked for
  const target = Math.max(0, Math.min(sheets(state.book.pages), state.target + by));
  if (target === state.target) return;
  state.target = target;
  state.turned = true;
  update();
  wantPages();
  raf ||= requestAnimationFrame(frame);
}

// Go straight to `k` leaves turned, without turning the leaves in between (the slider, Home and End).
function jumpTo(k) {
  state.k = state.target = Math.max(0, Math.min(sheets(state.book.pages), k));
  state.turn = null;
  state.turned = true;
  update();
  wantPages();
}

function frame(now) {
  raf = 0;
  const dt = last === null ? 0 : now - last;
  last = now;
  if (!state.book) { // the file could not be read: the turn ends with it
    state.turn = null;
    last = null;
    return;
  }
  if (!state.turn) {
    if (state.k === state.target) {
      last = null;
      return;
    }
    const forward = state.target > state.k;
    state.turn = { leaf: forward ? state.k : state.k - 1, forward, p: 0 };
    update();
    wantPages(); // this leaf's pages first: the target may be leaves ahead
  }
  const turn = state.turn;
  turn.p = Math.min(1, turn.p + (dt * Math.min(4, Math.max(1, Math.abs(state.target - state.k)))) / TURN_MS);
  if (turn.p === 1) {
    state.k += turn.forward ? 1 : -1;
    state.turn = null;
    update();
    showPages();
  } else drawLeaf();
  raf = requestAnimationFrame(frame);
}

async function load(file) {
  const me = ++state.loading;
  state.status = `Reading ${file.name}…`;
  update();
  try {
    const info = await readInterior(pdfjs, new Uint8Array(await file.arrayBuffer()), PDFJS_ASSETS);
    if (me !== state.loading) return info.doc.loadingTask.destroy(); // a newer file was picked meanwhile
    state.book?.doc.loadingTask.destroy();
    state.book = { ...info, bleed: detectBleed(info.view, info.trimBoxes[0]) };
    state.name = file.name;
    state.status = '';
    state.k = state.target = 0; // a new book starts closed, front up
    state.turn = null;
    $('in-bleed').value = evenBleed(state.book.bleed) ?? '';
    update();
    scene?.view('front'); // a new book starts square on to its front
    renderPages(); // not the previous book's pages while this one renders
  } catch (e) {
    if (me !== state.loading) return;
    state.book?.doc.loadingTask.destroy();
    state.book = null;
    cache?.clear();
    scene?.setPages({}); // not the freed textures, which the next book's block would draw and upload again
    state.status = `Could not read ${file.name}: ${e.message}`;
    update();
  }
}

// The cover is its own document, added, replaced or removed without touching the interior (PLAN.md section 1).
async function loadCover(file) {
  const me = ++state.coverLoading;
  state.coverStatus = `Reading ${file.name}…`;
  state.coverRefused = false;
  update();
  try {
    const info = await readCover(pdfjs, new Uint8Array(await file.arrayBuffer()), PDFJS_ASSETS);
    const insideView = info.pages === 2 ? (await info.doc.getPage(2)).view : null; // its size is its own
    if (me !== state.coverLoading) return info.doc.loadingTask.destroy(); // a newer cover was picked meanwhile
    state.cover?.doc.loadingTask.destroy();
    state.cover = { ...info, insideView, name: file.name, bleed: detectBleed(info.view, info.trimBoxes[0]) };
    state.coverStatus = '';
    $('in-cover-bleed').value = evenBleed(state.cover.bleed) ?? '';
  } catch (e) {
    if (me !== state.coverLoading) return;
    const kept = state.cover ? ` ${state.cover.name} is kept.` : '';
    state.coverStatus = `Could not read ${file.name} as a cover. ${e.message}${kept}`;
    state.coverRefused = true;
  }
  update();
}

function removeCover() {
  state.coverLoading++; // a cover still being read is dropped too
  state.cover?.doc.loadingTask.destroy();
  state.cover = null;
  state.coverStatus = '';
  state.coverRefused = false;
  update();
  $('cover-file').focus(); // the button just hid itself: keep the keyboard where a cover is added
}

// A bleed typed for every edge of `doc`, the book or the cover; false while it is no bleed yet.
function typeBleed(doc, value) {
  const v = Number(value);
  if (!doc || value === '' || v < 0) return false;
  const bleed = { left: v, right: v, top: v, bottom: v, edited: true };
  const trim = trimSize(doc.view, bleed);
  if (trim.width <= 0 || trim.height <= 0) return false; // more bleed than page
  doc.bleed = bleed;
  update();
  return true;
}

$('in-card').value = state.card;
$('spine-ok').textContent = DEFAULTS.spineOk;
$('spine-warn').textContent = DEFAULTS.spineWarn;
$('in-card').addEventListener('input', (e) => {
  if (e.target.value === '' || !(Number(e.target.value) >= 0)) return;
  state.card = Number(e.target.value);
  update();
});
$('in-cover-bleed').addEventListener('input', (e) => typeBleed(state.cover, e.target.value));
$('cover-remove').addEventListener('click', removeCover);

$('in-grammage').value = DEFAULTS.grammage;
$('in-volume').value = DEFAULTS.volume;
$('in-caliper').value = state.caliper;

$('in-bleed').addEventListener('input', (e) => {
  if (typeBleed(state.book, e.target.value)) renderPages(); // the crop to the trim changed
});
for (const id of ['in-grammage', 'in-volume']) {
  $(id).addEventListener('input', () => {
    const c = caliper(Number($('in-grammage').value), Number($('in-volume').value));
    if (!(c > 0)) return; // empty or zero while retyping
    state.caliper = $('in-caliper').value = round(c, 1);
    update();
  });
}
$('in-caliper').addEventListener('input', (e) => {
  if (!(Number(e.target.value) > 0)) return;
  state.caliper = Number(e.target.value);
  update();
});

$('views').addEventListener('click', (e) => {
  if (e.target.dataset.view) scene.view(e.target.dataset.view);
});
$('prev').addEventListener('click', () => turnBy(-1));
$('next').addEventListener('click', () => turnBy(+1));
$('turn').addEventListener('input', (e) => jumpTo(Number(e.target.value)));
// Click a page to turn it, drag anywhere to rotate (PLAN.md section 7). The orbit controls rotate on every
// drag; a press that moves less than CLICK_PX in all is a click, which turns the page under it.
const CLICK_PX = 5;
const canvas = $('scene');
let press = null; // { x, y, moved } of the primary button or first finger held down on the view
// Show what a click at (x, y) would do: a pointer over a page, a grab hand elsewhere. Nothing on the page
// moves: a lift under the pointer was tried and looked wrong (PLAN.md section 7).
function hoverAt(x, y) {
  setHover(state.book ? scene.pick(x, y) : null);
}
function setHover(side) {
  canvas.style.cursor = press ? 'grabbing' : side ? 'pointer' : 'grab';
}
if (scene) {
  canvas.style.cursor = 'grab';
  canvas.addEventListener('pointerdown', (e) => {
    if (press) press.moved = Infinity; // a second finger: a pinch or pan, not a click
    else if (e.button === 0) press = { x: e.clientX, y: e.clientY, moved: 0 };
    if (e.pointerType === 'mouse') hoverAt(e.clientX, e.clientY); // touch has no hover
  });
  canvas.addEventListener('pointermove', (e) => {
    if (press) {
      press.moved = Math.max(press.moved, Math.hypot(e.clientX - press.x, e.clientY - press.y));
      if (press.moved >= CLICK_PX) setHover(null); // a drag: the book rotates, no page turns
    } else if (e.pointerType === 'mouse') hoverAt(e.clientX, e.clientY); // touch has no hover
  });
  canvas.addEventListener('pointerup', (e) => {
    const click = press && e.button === 0 && press.moved < CLICK_PX;
    press = null;
    const side = click && state.book ? scene.pick(e.clientX, e.clientY) : null;
    if (side) turnBy(side === 'right' ? 1 : -1);
    if (e.pointerType === 'mouse') hoverAt(e.clientX, e.clientY);
  });
  canvas.addEventListener('pointercancel', () => {
    press = null;
    setHover(null); // picked again on the next move
  });
  canvas.addEventListener('pointerleave', () => press || setHover(null));
  canvas.addEventListener('wheel', (e) => press || hoverAt(e.clientX, e.clientY)); // the orbit controls zoomed first
}

// ← → turn a leaf, Home and End go to the front and the back; not while typing in a field (the slider
// handles its own keys) or with a modifier held, which belongs to the browser.
const KEYS = { ArrowLeft: () => turnBy(-1), ArrowRight: () => turnBy(+1), Home: () => jumpTo(0), End: () => jumpTo(Infinity) };
const held = (e) => e.repeat && Math.abs(state.target - state.k) >= 4; // a held key: the book stops soon after it is let go
document.addEventListener('keydown', (e) => {
  if (held(e) && e.key === 'Enter' && e.target.closest('#pager button')) return e.preventDefault(); // Enter clicks on every repeat
  const act = KEYS[e.key];
  if (!act || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.target.closest('input:not([type=file]), textarea, select')) return;
  if (!state.book || !scene) return;
  e.preventDefault();
  if (held(e)) return;
  act();
});

for (const [id, open] of [['file', load], ['cover-file', loadCover]]) {
  $(id).addEventListener('change', (e) => {
    const file = e.target.files[0];
    e.target.value = ''; // browsers fire no change for the file already picked, e.g. a re-exported book.pdf
    if (file) open(file);
  });
}
for (const zone of [$('drop'), $('cover-drop')]) {
  zone.addEventListener('dragover', () => zone.classList.add('over'));
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
}
// The whole page takes the drop, so a near miss doesn't make the browser open the PDF itself: a cover on its
// own box, an interior anywhere else.
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => {
  e.preventDefault();
  for (const zone of [$('drop'), $('cover-drop')]) zone.classList.remove('over');
  const file = e.dataTransfer.files[0];
  if (!file) return;
  if (e.target.closest('#cover-drop')) loadCover(file);
  else load(file);
});
