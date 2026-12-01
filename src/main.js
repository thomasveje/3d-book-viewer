// Entry point. The viewer is built up milestone by milestone (docs/PLAN.md section 10).
import * as pdfjs from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { readInterior } from './pdf/read.js';
import { renderPage } from './pdf/render.js';
import { pageCache } from './pages.js';
import { stacks } from './geometry.js';
import { createScene } from './scene.js';
import { blockThickness, caliper, DEFAULTS, detectBleed, pageBleed, pagesNear, sheets, spread, spreadLabel, trimSize } from './book.js';

pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
// Files pdf.js fetches while rendering, from our own site (copied there by vite.config.js), never a CDN.
// Fonts a PDF doesn't embed use pdf.js's own substitutes, not the system's, so they look the same everywhere.
const asset = (dir) => new URL(`pdfjs/${dir}/`, document.baseURI).href;
const PDFJS_ASSETS = { useSystemFonts: false, wasmUrl: asset('wasm'), cMapUrl: asset('cmaps'), iccUrl: asset('iccs'), standardFontDataUrl: asset('standard_fonts') };

const $ = (id) => document.getElementById(id);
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
  caliper: caliper(DEFAULTS.grammage, DEFAULTS.volume), // last valid value, µm; inputs may be empty while retyping
  status: '',
  pagesError: '', // why a page could not be rendered; shown until the pages are rendered afresh
  k: 0, // leaves turned: 0 = closed front up, sheets = closed back up (PLAN.md section 5)
  loading: 0, // only the most recent load may change the state
};

// Show the state. Inputs are written by load() and the handlers, not here, so typing isn't overwritten; the
// slider excepted, which follows the leaves turned by the keys and buttons.
function update() {
  const { book } = state;
  $('status').textContent = state.status || state.pagesError;
  $('result').hidden = !book;
  $('views').hidden = $('pager').hidden = !book || !scene;
  if (!book) return scene?.setBook(null);
  const { pages, view, bleed } = book;
  const trim = trimSize(view, bleed);
  const even = evenBleed(bleed);
  const amount = even !== null
    ? `${fmt(even, 2)} mm`
    : `left ${fmt(bleed.left, 2)}, right ${fmt(bleed.right, 2)}, top ${fmt(bleed.top, 2)}, bottom ${fmt(bleed.bottom, 2)} mm`;
  const source = bleed.edited ? 'entered' : bleed.detected ? 'from the TrimBox' : 'default, no TrimBox read';
  $('name').textContent = state.name;
  $('pages').textContent = pages % 2 ? `${pages} (odd: the last leaf has a blank back)` : pages;
  $('trim').textContent = `${fmt(trim.width)} × ${fmt(trim.height)} mm`;
  $('bleed').textContent = `${amount} (${source})`;
  $('sheets').textContent = sheets(pages);
  const thickness = blockThickness(pages, state.caliper);
  $('block').textContent = `${fmt(thickness, 2)} mm (${fmt(state.caliper)} µm per sheet)`;
  const leaves = sheets(pages);
  $('turn').max = leaves;
  $('turn').value = state.k;
  $('spread').textContent = spreadLabel(state.k, pages);
  $('turn').setAttribute('aria-valuetext', $('spread').textContent); // screen readers say the pages, not the leaf count
  $('prev').disabled = state.k === 0;
  $('next').disabled = state.k === leaves;
  const st = stacks(trim, leaves, state.caliper / 1000, state.k);
  $('views').querySelector('[data-view=spine]').disabled = Boolean(st.left && st.right); // open: no spine preset
  scene?.setBook(st);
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

// Which page each face of the two stacks shows: the spread on top, page 1 under the left stack and the last
// page under the right one (blank when it isn't printed); null for a face that isn't there or is blank.
function faces() {
  const { pages } = state.book;
  const { k } = state;
  const { left, right } = spread(k, pages);
  const last = spread(sheets(pages), pages).left;
  return { leftTop: left, rightTop: right, leftBottom: k > 0 ? 1 : null, rightBottom: k < sheets(pages) ? last : null };
}

// Put whatever is rendered on the book; the rest stays bare paper until it arrives.
function showPages() {
  const f = faces();
  scene.setPages(Object.fromEntries(Object.entries(f).map(([face, n]) => [face, n && cache.get(n)])));
  $('scene').dataset.pages = state.pagesError ? 'failed' : cache.pending().length ? 'rendering' : 'done'; // for tests
}

// Ask for the pages in view and the ones around them, then show what is ready.
function wantPages() {
  const f = faces();
  cache.want([...Object.values(f), ...pagesNear(state.k, state.book.pages)].filter(Boolean)); // repeats are harmless
  showPages();
}

// Start rendering the pages afresh, for a new file or bleed.
function renderPages() {
  if (!scene || !state.book) return;
  if (state.pagesError) {
    state.pagesError = '';
    update(); // draws, so before clear() frees the textures still on the block
  }
  cache.clear();
  wantPages();
}

// Show the book with `k` leaves turned (clamped to the book). The camera stays where it is. Only reachable
// with a book and a scene: the bar is hidden otherwise and the key handler checks.
function turnTo(k) {
  k = Math.max(0, Math.min(sheets(state.book.pages), k));
  if (k === state.k) return;
  state.k = k;
  update();
  wantPages();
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
    state.k = 0; // a new book starts closed, front up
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

$('in-grammage').value = DEFAULTS.grammage;
$('in-volume').value = DEFAULTS.volume;
$('in-caliper').value = state.caliper;

$('in-bleed').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  if (!state.book || e.target.value === '' || v < 0) return;
  const bleed = { left: v, right: v, top: v, bottom: v, edited: true };
  const trim = trimSize(state.book.view, bleed);
  if (trim.width <= 0 || trim.height <= 0) return; // more bleed than page
  state.book.bleed = bleed;
  update();
  renderPages(); // the crop to the trim changed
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
$('prev').addEventListener('click', () => turnTo(state.k - 1));
$('next').addEventListener('click', () => turnTo(state.k + 1));
$('turn').addEventListener('input', (e) => turnTo(Number(e.target.value)));
// ← → turn a leaf, Home and End go to the front and the back; not while typing in a field (the slider
// handles its own keys) or with a modifier held, which belongs to the browser.
const KEYS = { ArrowLeft: (k) => k - 1, ArrowRight: (k) => k + 1, Home: () => 0, End: () => Infinity };
document.addEventListener('keydown', (e) => {
  const to = KEYS[e.key];
  if (!to || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.target.closest('input:not([type=file]), textarea, select')) return;
  if (!state.book || !scene) return;
  e.preventDefault();
  turnTo(to(state.k));
});

$('file').addEventListener('change', (e) => {
  const file = e.target.files[0];
  e.target.value = ''; // browsers fire no change for the file already picked, e.g. a re-exported book.pdf
  if (file) load(file);
});
const drop = $('drop');
drop.addEventListener('dragover', () => drop.classList.add('over'));
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
// The whole page takes the drop, so a near miss doesn't make the browser open the PDF itself.
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  if (e.dataTransfer.files[0]) load(e.dataTransfer.files[0]);
});
