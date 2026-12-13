// Entry point. The viewer is built up milestone by milestone (docs/PLAN.md section 10).
import * as pdfjs from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { readInterior } from './pdf/read.js';
import { renderPage } from './pdf/render.js';
import { pageCache } from './pages.js';
import { CARD_CURL, CURL, leafShade, stacks, withSquares } from './geometry.js';
import { createScene } from './scene.js';
import { classify, coverPages, flags, interiorSizes, isCaseWrap, mixedText, pagesText, pageSizes, part } from './classify.js';
import { defaults, forgetSettings, loadSettings, saveSettings } from './settings.js';
import { BOARD_EDGES, coverPageBleed, coverRegions, designedSpine, hardcover, paperback, sheetFromCover, spineCheck, spineFor, spineStatus, turnIns } from './cover.js';
import { blockThickness, bleedFor, caliper, coverPlace, DEFAULTS, detectBleed, faces, items, pageBleed, pagesNear, PAPERS, paperName, sheets, spreadLabel, TRIM_SIZES, namedTrim, trimSize } from './book.js';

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

// Paper, card, case and tolerance as the user left them in this browser (settings.js), read at start; state holds the live values.
const CASE_FIELDS = ['board', 'square', 'hinge', 'wrap', 'allowance'];
const caseOf = (s) => Object.fromEntries(CASE_FIELDS.map((k) => [k, s[k]])); // a hardcover's case from settings
const storage = () => localStorage;
const settings = loadSettings(storage);
const remember = (changes) => saveSettings(storage, changes);

// The one app state (PLAN.md section 8). Change it, then call update().
const state = {
  name: '',
  book: null, // { doc, first, pages, view, views, trimBoxes, bleed, flags }; doc is the open pdf.js document, its
  // pages first + 1 … first + pages the book's (classify.js part), bleed page 1's, flags the odd page count and mixed
  // page sizes (classify.js)
  cover: null, // { name, doc, first, pages, view, views, trimBoxes, bleed, insideView }, as book; loaded before, with or
  // after the interior, from its own file or a combined one, whose doc the book shares
  coverMaps: null, // { outside, inside } textures of the cover's pages once rendered (inside null for one page), kept until the next render is done
  binding: null, // 'paperback' or 'hardcover' as picked for this cover, or null: guessed (bindingKind)
  card: settings.card, // mm, last valid value
  case: caseOf(settings), // a hardcover's board, square, hinge, wrap and allowance, mm, last valid values
  spineOk: settings.spineOk, // mm the spine and height may be off and be OK; up to spineWarn a warning, beyond an error
  spineWarn: settings.spineWarn,
  spineFrom: 'paper', // what the book's thickness in 3D comes from with a cover: 'paper' or 'cover' (PLAN.md section 3)
  caliper: settings.caliper, // last valid value, µm; inputs may be empty while retyping
  status: '',
  coverStatus: '', // why the cover's pages did not render, shown as an error
  pagesError: '', // why a page could not be rendered; shown until the pages are rendered afresh
  k: 0, // items turned, covers included: 0 = closed front up, items = closed back up (PLAN.md section 5)
  target: 0, // the k paging is heading for, shown in the bar; leaves turn one at a time until k gets there
  turn: null, // the leaf turning now: { leaf, forward, p } with p the share of the turn done, 0 → 1
  turned: false, // a page has been turned: the hint on how to turn pages has done its job
  loading: 0, // only the most recent load may change the state
  shownBound: null, // the cover as the book was last shown with it (bound()), to keep the reader's place when it changes
  files: [], // the files of the last drop, { name, info, sizes, role } (load), kept open while the wizard may change their roles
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
// The printer's tolerance, as the user set it (settings.js).
const limit = (status) => ({ ok: `within ±${state.spineOk} mm`, warn: `over ±${state.spineOk} mm`, error: `over ±${state.spineWarn} mm` })[status];
// "Error: cover spine 4.38 mm too wide (over ±1 mm)", or a height with "taller" and "shorter".
function verdict(difference, what, more, less) {
  const status = spineStatus(difference, state.spineOk, state.spineWarn);
  const d = round(difference, 2);
  const off = d ? `${what} ${fmt(Math.abs(d), 2)} mm ${d > 0 ? more : less}` : `${what} matches`;
  return { status, text: `${VERDICT[status]}: ${off} (${limit(status)})` };
}

// The cover and, with an interior, its spine check (PLAN.md section 3).
function showCover() {
  const { cover, book } = state;
  say('cover-status', state.coverStatus);
  $('cover-status').dataset.status = state.coverStatus ? 'error' : '';
  $('cover').hidden = $('cover-settings').hidden = $('binding').hidden = !cover;
  if (!cover) return;
  showBinding();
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
  const b = binding();
  const c = spineCheck(ct, trim, book.pages, state.caliper, b, state.spineOk, state.spineWarn);
  $('spine-designed').textContent = c.designed > 0 ? `${fmt(c.designed, 2)} mm`
    : `none: the cover is narrower than ${b.hard ? 'its boards and wraps' : 'two pages'}`;
  const block = `${fmt(blockThickness(book.pages, state.caliper), 2)} block`;
  $('spine-expected').textContent = `${fmt(c.expected, 2)} mm (${b.hard
    ? `${block} + 2 × ${fmt(state.caliper / 1000, 3)} flyleaf + 2 × ${fmt(b.board, 2)} board${b.allowance ? ` + ${fmt(b.allowance, 2)} allowance` : ''}`
    : `${block} + 2 × ${fmt(b.board, 2)} card`})`;
  const spine = c.designed > 0 ? verdict(c.difference, 'cover spine', 'too wide', 'too narrow')
    : { status: 'error', text: 'Error: the cover has no room for a spine' }; // a difference would mean nothing
  say('spine-difference', spine.text);
  $('spine-difference').dataset.status = spine.status;
  const against = b.hard ? 'the boards' : 'the trim'; // a case wrap's height less its wraps
  const height = verdict(c.heightDifference, 'cover', `taller than ${against}`, `shorter than ${against}`);
  say('cover-height', height.text);
  $('cover-height').dataset.status = height.status;
}

// The binding (PLAN.md section 3): as picked for this cover, or guessed: a case wrap (classify.js) is a
// hardcover's. A cover with an inside spread is a paperback's: a hardcover's is one page, the endpapers cover
// the inside of the case (decision 2026-12-12, Thomas).
function bindingKind() {
  const { cover, book } = state;
  if (!cover || cover.insideView) return 'paperback';
  if (state.binding) return state.binding;
  return book && isCaseWrap(trimSize(cover.view, cover.bleed), trimSize(book.view, book.bleed)) ? 'hardcover' : 'paperback';
}
// The cover's material as cover.js measures it.
const binding = () => (bindingKind() === 'hardcover' ? hardcover(state.case) : paperback(state.card));
function showBinding() {
  const kind = bindingKind();
  $('in-binding').value = kind;
  $('in-binding').options[1].disabled = !!state.cover.insideView;
  $('paperback-fields').hidden = kind !== 'paperback';
  $('hardcover-fields').hidden = kind !== 'hardcover';
  $('binding-note').textContent = state.cover.insideView
    ? "This cover has an inside spread, so it is a paperback's: a hardcover's case wrap is one page."
    : !state.binding && state.book ? `Guessed from the cover's height: ${kind === 'hardcover' ? 'a case wrap, taller than the trim by its squares and wraps' : 'about the trim'}.` : '';
}

// The book's items and their thickness (PLAN.md section 5): with a cover, a card (or, until they are drawn,
// a hardcover's board) on either side of the leaves, and a hardcover's flyleaf between it and them.
const bound = () => (state.cover ? bindingKind() : null); // the cover as book.js counts items
const covered = () => !!bound();
const count = () => items(state.book.pages, bound());
// The paper leaves drawn: the block's, and a hardcover's flyleaves, which are paper too.
const paperLeaves = () => count() - (covered() ? 2 : 0);
const card = () => (covered() ? binding().board : null);
const isCard = (i) => covered() && (i === 0 || i === count() - 1);
// The cover's designed spine, or null without a cover and interior.
function designed() {
  const { cover, book } = state;
  return cover && book ? designedSpine(trimSize(cover.view, cover.bleed), trimSize(book.view, book.bleed), binding()) : null;
}
// Whether the book's thickness in 3D is asked to come from a cover there is.
const askedCover = () => state.spineFrom === 'cover' && covered();
// A sheet's thickness in 3D from the cover's spine, mm: null unless asked for and the cover leaves room for it.
const coverSheet = () => (askedCover() ? sheetFromCover(designed(), sheets(state.book.pages), binding()) : null);
// A sheet's thickness in 3D, mm: what the cover's spine leaves each sheet, or the paper's caliper.
const sheetMm = () => coverSheet() ?? state.caliper / 1000;

// Show the state. Inputs are written by load() and the handlers, not here, so typing isn't overwritten; the
// slider excepted, which follows the leaves turned by the keys and buttons.
function update() {
  const { book } = state;
  say('status', state.status || state.pagesError);
  $('result').hidden = $('settings').hidden = $('paper').hidden = !book;
  showFiles();
  $('views').hidden = $('pager').hidden = !book || !scene;
  $('hint').hidden = !book || !scene || state.turned;
  showCover();
  // The reader keeps their place as the cover comes, goes or changes binding: the same leaves turned
  // (book.js coverPlace), whatever changed it (a file, the binding, a bleed that changes the guess). A turn
  // under way lands at once, and the pages there and near are asked for.
  if (book && bound() !== state.shownBound) {
    state.k = state.target = coverPlace(state.target, book.pages, state.shownBound, bound());
    state.turn = null;
    if (scene) wantPages();
  }
  state.shownBound = bound();
  if (!book) {
    scene?.setLeaf(null);
    setCaseInside(null);
    return scene?.setBook(null);
  }
  const { pages, view, bleed } = book;
  const trim = trimSize(view, bleed);
  $('name').textContent = state.name;
  $('pages').textContent = book.flags.odd ? `${pages} (odd: the last leaf has a blank back)` : pages;
  const size = namedTrim(trim);
  $('trim').textContent = `${fmt(trim.width)} × ${fmt(trim.height)} mm${size?.name ? `, ${size.name}` : ''}${mixedText(book.flags.mixed)}`;
  $('in-trim').value = size ? TRIM_SIZES.indexOf(size) : '';
  for (const o of $('in-trim').options) o.disabled = !!o.value && !bleedFor(view, TRIM_SIZES[o.value]); // larger than the page
  $('trim').dataset.status = book.flags.mixed.length ? 'warn' : '';
  $('bleed').textContent = bleedText(bleed);
  $('sheets').textContent = sheets(pages);
  const thickness = blockThickness(pages, state.caliper);
  const sheet = coverSheet();
  const noRoom = askedCover() ? `; the cover's spine is too narrow for the ${binding().hard ? 'boards' : 'card'}` : '';
  $('block').textContent = sheet !== null
    ? `${fmt(sheets(pages) * sheet, 2)} mm in 3D, from the cover's spine (the paper gives ${fmt(thickness, 2)} mm)`
    : `${fmt(thickness, 2)} mm (${fmt(state.caliper)} µm per sheet${noRoom})`;
  $('turn').max = count();
  $('turn').value = state.target;
  $('spread').textContent = spreadLabel(state.target, pages, bound());
  $('turn').setAttribute('aria-valuetext', $('spread').textContent); // screen readers say the pages, not the leaf count
  $('prev').disabled = state.target === 0;
  $('next').disabled = state.target === count();
  drawBook();
}

// The book in the scene: two stacks, and the leaf between them while one turns.
function drawBook() {
  if (!scene) return;
  const { pages, view, bleed } = state.book;
  const trim = trimSize(view, bleed);
  const leaves = paperLeaves();
  const sheet = sheetMm();
  // The views frame the book as it lies at the target, so a view picked mid-turn fits once the leaves land;
  // Spine is disabled by those stacks, the rule presets uses: no spine preset while both stacks are there.
  const end = stacks(trim, leaves, sheet, state.target, card());
  $('views').querySelector('[data-view=spine]').disabled = Boolean(end.left && end.right);
  const leaf = loose();
  const [a, b] = leaf ? [leaf.leaf, leaf.leaf + 1] : [state.k, state.k];
  const st = stacks(trim, leaves, sheet, a, card(), b);
  // The cover wrapped round the block as it is drawn (PLAN.md section 3): its spine region as wide as the spine
  // of that block, so from the paper a spine designed for other paper shows its artwork creeping onto front or back.
  const { cover, coverMaps } = state;
  const spine = spineFor(sheets(pages) * sheet, sheet * 1000, binding()); // flyleaves as thick as the sheets drawn
  // Each panel's place on its page's texture (cover.js coverRegions, each page measured on its own size).
  const uv = {};
  // A hardcover's spine panel takes in its hinges, and its boards' edges show the wrap round them.
  const bd = binding();
  const outside = ['back', 'spinePanel', 'front', ...(bd.hard ? BOARD_EDGES : [])];
  const regionsOf = (map) => coverRegions(map.trim, trim, spine, bd); // the trim it was rendered for, as a new one renders
  for (const [n, map, names] of [[1, coverMaps?.outside, outside], [2, coverMaps?.inside, ['insideFront', 'insideBack']]]) {
    if (!map) continue;
    const regions = regionsOf(map);
    for (const name of names) uv[name] = { x: regions[name].x.map(map.u), y: regions[name].y.map(map.v) };
  }
  const hard = cover && bd.hard ? bd : null;
  // A hardcover's boards inside: the pastedowns and the turn-ins round them, drawn from the outside's artwork.
  let inside = null;
  if (hard && coverMaps?.outside) {
    inside = caseInside(coverMaps.outside, regionsOf(coverMaps.outside), bd);
    Object.assign(uv, { insideFront: { x: [0, 0.5], y: [0, 1] }, insideBack: { x: [0.5, 1], y: [0, 1] } });
  } else setCaseInside(null);
  scene.setCover(cover && { outside: coverMaps?.outside.texture, inside: inside ?? coverMaps?.inside?.texture ?? null, uv, case: hard });
  showPages(); // a new cover face, or the boards' insides drawn again, on the turning leaf
  // The views frame the boards, which stand past the pages.
  const framed = hard ? withSquares(end, hard.square) : end;
  scene.setBook(st, framed, Boolean(leaf || (st.left && st.right)), st.layers, trim); // a turn opens the book, if only partly
  drawLeaf();
}

// The inside of a hardcover's case (cover.js turnIns) as a texture, the boards side by side, from the outside's
// texture `map` (withBorder) and its `regions` (cover.js coverRegions): drawn again only when they change.
let caseInsideNow = null; // { map, key, texture }
function setCaseInside(now) {
  if (caseInsideNow && caseInsideNow.texture !== now?.texture) caseInsideNow.texture.dispose();
  caseInsideNow = now;
}
function caseInside(map, regions, b) {
  const { width, height, bands } = turnIns(regions, b);
  const key = JSON.stringify(bands);
  if (caseInsideNow?.map === map && caseInsideNow.key === key) return caseInsideNow.texture;
  const k = map.pxPerMm;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * k));
  canvas.height = Math.max(1, Math.round(height * k));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // the endpaper: times the paper's colour, as a page is
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const source = map.texture.image;
  for (const { from, to, flipX, flipY } of bands) {
    const [sx, sy] = map.px(from.x[0], from.y[1]); // top left
    const [sw, sh] = [(from.x[1] - from.x[0]) * k, (from.y[1] - from.y[0]) * k];
    const [dx, dy] = [to.x[0] * k, canvas.height - to.y[1] * k];
    const [dw, dh] = [(to.x[1] - to.x[0]) * k, (to.y[1] - to.y[0]) * k];
    ctx.save();
    ctx.translate(dx + (flipX ? dw : 0), dy + (flipY ? dh : 0));
    ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, dw, dh);
    ctx.restore();
  }
  setCaseInside({ map, key, texture: scene.texture(canvas) });
  return caseInsideNow.texture;
}

// The loose leaf alone: each frame of a turn moves the leaf, and the stacks only bend to the gutter.
function drawLeaf() {
  const leaf = loose();
  if (!leaf) return scene.setLeaf(null);
  const { book } = state;
  const trim = trimSize(book.view, book.bleed);
  const cover = isCard(leaf.leaf);
  const sheet = cover ? card() : sheetMm(); // mm
  const board = cover && binding().hard ? (leaf.leaf === 0 ? 'front' : 'back') : null; // a hardcover's board doesn't bend
  scene.setLeaf({ t: leaf.t, trim, sheet, back: leaf.back, shade: leafShade(leaf.leaf, count(), leaf.t), curl: cover ? CARD_CURL : CURL, board });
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
  render: async (n, signal) => scene.texture(await renderPage(state.book.doc, state.book.first + n, pageBleed(state.book, n), signal)),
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
  const { pages } = state.book;
  return leaf ? faces(leaf.leaf, pages, leaf.leaf + 1, bound()) : faces(state.k, pages, state.k, bound());
}

// Put whatever is rendered on the book; the rest stays bare paper until it arrives.
function showPages() {
  const f = facesNow();
  const map = (n) => (typeof n === 'string' ? scene.coverFace(n) : n && cache.get(n)); // a cover face or a page
  scene.setPages(Object.fromEntries(Object.entries(f).map(([face, n]) => [face, map(n)])));
  $('scene').dataset.pages = state.pagesError ? 'failed' : cache.pending().length ? 'rendering' : 'done'; // for tests
}

// Ask for the pages in view and the ones around them, then show what is ready.
function wantPages() {
  const f = facesNow();
  const near = pagesNear(state.target, state.book.pages, bound());
  cache.want([...Object.values(f), ...near].filter((n) => typeof n === 'number')); // repeats are harmless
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
  const target = Math.max(0, Math.min(count(), state.target + by));
  if (target === state.target) return;
  state.target = target;
  state.turned = true;
  update();
  wantPages();
  raf ||= requestAnimationFrame(frame);
}

// Go straight to `k` leaves turned, without turning the leaves in between (the slider, Home and End).
function jumpTo(k) {
  state.k = state.target = Math.max(0, Math.min(count(), k));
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

// A cover { …part, name, bleed, insideView }: page 1's bleed, and page 2's size when there is one (its own).
const coverOf = (p, name) => ({ ...p, name, bleed: detectBleed(p.view, p.trimBoxes[0]), insideView: p.views[1] ?? null });

// Close the documents given that nothing uses any more: not the book, not the cover (a combined file is one
// document for both, PLAN.md section 4), not the files the wizard may still give other roles.
function closeUnused(...docs) {
  const used = [state.book?.doc, state.cover?.doc, ...state.files.map((f) => f.info.doc)];
  for (const doc of new Set(docs)) if (doc && !used.includes(doc)) doc.loadingTask.destroy();
}

// The book from `p` (part), a new book closed front up and seen square on to its front.
function setBook(p, name) {
  state.book = { ...p, bleed: detectBleed(p.view, p.trimBoxes[0]), flags: flags(interiorSizes(p)) };
  state.name = name;
  state.k = state.target = 0;
  state.turn = null;
  $('in-bleed').value = evenBleed(state.book.bleed) ?? '';
  update();
  scene?.view('front');
  renderPages(); // not the previous book's pages while this one renders
}

// The cover from `p` (part), added to or replacing the one there; the reader keeps their place.
function setCover(p, name) {
  state.cover = coverOf(p, name);
  state.binding = null; // guessed again for this cover
  setCoverMaps(null); // bare card until its own pages arrive, not the old cover's
  renderCover();
  $('in-cover-bleed').value = evenBleed(state.cover.bleed) ?? '';
}

// Give the files their roles (classify.js role): an interior replaces the book, a cover the cover, and a
// combined file both, its first pages the cover (case C). What isn't replaced stays: a cover is kept when an
// interior comes, and an interior when a cover comes.
function apply(files) {
  const old = [state.book?.doc, state.cover?.doc, ...state.files.map((f) => f.info.doc)];
  // Given again with other roles (wizard step 1), these files first give up what they were taken as.
  const mine = files.map((f) => f.info.doc);
  if (mine.includes(state.cover?.doc)) {
    state.cover = null;
    renderCover();
  }
  if (mine.includes(state.book?.doc)) {
    state.book = null;
    state.pagesError = ''; // its pages' failure goes with it
    cache?.clear();
    scene?.setPages({}); // not the freed textures, which the next book's block would draw and upload again
  }
  state.files = files;
  for (const { name, info, sizes, role } of files) {
    if (role === 'cover') setCover(part(info, 0), name);
    else if (role === 'interior') setBook(part(info, 0), name);
    else {
      const n = coverPages(sizes);
      const c = part(info, 0, n);
      const p = part(info, n);
      setCover(c, `${name}, ${pagesText(c)}`);
      setBook(p, `${name}, ${pagesText(p)}`);
    }
  }
  closeUnused(...old);
  update();
  if (state.book && scene) wantPages(); // the place in the book may have moved
}

// What the book is made of now: 'A' interior and cover, 'B' interior only, 'C' both from one file, 'cover'
// a cover alone, or null for nothing.
function bookCase() {
  const { book, cover } = state;
  if (!book) return cover ? 'cover' : null;
  return !cover ? 'B' : cover.doc === book.doc ? 'C' : 'A';
}

// Read the files dropped or picked, classify them by page size (classify.js) and take them as they look.
// The wizard opens for the first files of a visit, when the files change what the book is made of, and
// when they make no book together; a file that replaces one of the same kind goes straight in (decision
// 2026-12-11). A file that can't be read is said, and changes nothing.
let wizardSeen = false;
async function load(list) {
  const me = ++state.loading;
  const total = list.length; // now: a drop's file list may be emptied once its event is over
  const files = [...list].slice(0, 2); // not a folder's worth of print PDFs in memory at once
  state.status = `Reading ${files.map((f) => f.name).join(' and ')}…`;
  $('drop').dataset.state = 'reading'; // for tests
  update();
  const results = await Promise.allSettled(files.map(async (f) => readInterior(pdfjs, new Uint8Array(await f.arrayBuffer()), PDFJS_ASSETS)));
  if (me !== state.loading) return results.forEach((r) => r.value?.doc.loadingTask.destroy()); // a newer drop came meanwhile
  const read = [];
  const errors = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') read.push({ name: files[i].name, info: r.value, sizes: pageSizes(r.value) });
    else errors.push(`Could not read ${files[i].name}: ${r.reason.message}`);
  });
  if (total > 2) errors.push(`Only the first two of ${total} files were read: a book is one or two PDFs.`);
  state.status = errors.join(' ');
  if (read.length) {
    const { roles, case: kase } = classify(read.map((f) => f.sizes));
    read.forEach((f, i) => { f.role = roles[i]; });
    const before = bookCase();
    apply(read);
    listFiles();
    if (!wizardSeen || bookCase() !== before || (read.length > 1 && !kase)) openWizard();
  }
  update();
  $('drop').dataset.state = 'done';
}

function removeCover() {
  const old = state.cover?.doc;
  state.cover = null;
  if (old !== state.book?.doc) state.files = state.files.filter((f) => f.info.doc !== old); // the wizard can't give it a role
  // shortcut: a combined file is then listed as interior, which apply() takes as the whole file, so a role
  // change to another file of that drop brings the cover pages back as pages; give apply a first page if it matters.
  else for (const f of state.files) if (f.info.doc === old) f.role = 'interior'; // a combined file: what is left
  closeUnused(old); // not a combined file's, which the book still uses
  listFiles();
  renderCover();
  update();
  // The button just hid itself: keep the keyboard where a cover is added, or in the wizard, outside which
  // nothing takes focus while it is open.
  ($('wizard').open ? $('wizard-next') : $('file')).focus();
}

// A cover page's texture, with a border of bare card round the artwork: where a panel reaches past the page
// (a cover shorter than the trim, or a spine far wider than designed), the edge pixels the texture repeats are
// blank, as in print. `trimHeight`: the page's, mm. With `u` and `v`, mm from the bottom left of the page's trim → texture coordinates.
const BORDER_PX = 2;
function withBorder(page, trimHeight) {
  const canvas = document.createElement('canvas');
  canvas.width = page.width + 2 * BORDER_PX;
  canvas.height = page.height + 2 * BORDER_PX;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // times the card's colour, as the page is
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(page, BORDER_PX, BORDER_PX);
  const pxPerMm = page.height / trimHeight; // the page is rendered cropped to its trim
  const along = (px) => (mm) => (mm * pxPerMm + BORDER_PX) / px;
  // `px`: mm from the bottom left of the trim → canvas pixels from the top left, and pixels per mm.
  const px = (x, y) => [x * pxPerMm + BORDER_PX, canvas.height - (y * pxPerMm + BORDER_PX)];
  return { texture: scene.texture(canvas), u: along(canvas.width), v: along(canvas.height), px, pxPerMm };
}

// The cover's pages as textures, rendered afresh for a new cover or cover bleed. The old ones stay on the book
// until the new ones are ready, then are freed (a new cover drops them first: setCover).
let coverRender = null; // AbortController of the render in progress
function setCoverMaps(maps) {
  for (const m of Object.values(state.coverMaps ?? {})) m?.texture.dispose();
  state.coverMaps = maps;
}
async function renderCover() {
  coverRender?.abort();
  state.coverStatus = '';
  const { cover } = state;
  if (!scene || !cover) {
    setCoverMaps(null);
    if (scene) $('scene').dataset.cover = 'none'; // for tests
    return;
  }
  $('scene').dataset.cover = 'rendering';
  const controller = (coverRender = new AbortController());
  const { signal } = controller;
  try {
    const maps = [];
    for (let n = 1; n <= cover.pages; n++) {
      const bleed = coverPageBleed(cover, n);
      const trim = trimSize(n === 1 ? cover.view : cover.insideView, bleed);
      maps.push({ ...withBorder(await renderPage(cover.doc, cover.first + n, bleed, signal), trim.height), trim });
    }
    if (signal.aborted) return maps.forEach((m) => m.texture.dispose());
    setCoverMaps({ outside: maps[0], inside: maps[1] ?? null });
    $('scene').dataset.cover = 'done';
  } catch (e) {
    if (signal.aborted) return;
    setCoverMaps(null);
    state.coverStatus = `Could not render ${cover.name}: ${e.message}`;
    $('scene').dataset.cover = 'failed';
  }
  update();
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

// The tolerance: OK within ± spineOk, a warning up to ± spineWarn, which can't be less.
for (const id of ['in-spine-ok', 'in-spine-warn']) {
  $(id).addEventListener('input', () => {
    const [ok, warn] = [$('in-spine-ok').value, $('in-spine-warn').value].map((v) => (v === '' ? NaN : Number(v)));
    const taken = ok >= 0 && warn >= ok; // not while empty or crossed
    for (const field of ['in-spine-ok', 'in-spine-warn']) $(field).ariaInvalid = String(!taken); // shown, but not the one in use
    if (!taken) return;
    Object.assign(state, { spineOk: ok, spineWarn: warn });
    remember({ spineOk: ok, spineWarn: warn });
    update();
  });
}
for (const k of ['card', ...CASE_FIELDS]) {
  $(`in-${k}`).addEventListener('input', (e) => {
    const v = Number(e.target.value);
    if (e.target.value === '' || !(v >= 0)) return;
    if (k === 'card') state.card = v;
    else state.case[k] = v;
    remember({ [k]: v });
    update();
  });
}
$('in-binding').addEventListener('change', (e) => {
  state.binding = e.target.value;
  update();
});
$('in-cover-bleed').addEventListener('input', (e) => {
  if (typeBleed(state.cover, e.target.value)) renderCover(); // the crop to the cover's trim changed
});
$('cover-remove').addEventListener('click', removeCover);
for (const radio of document.querySelectorAll('[name=spine-from]')) {
  radio.addEventListener('change', (e) => {
    state.spineFrom = e.target.value;
    update();
  });
}

// The fields show the settings remembered, or the defaults; the paper select the preset they are, if any.
function showSettings(s) {
  for (const k of ['grammage', 'volume', 'caliper', 'card', ...CASE_FIELDS]) $(`in-${k}`).value = s[k];
  $('in-spine-ok').value = s.spineOk;
  $('in-spine-warn').value = s.spineWarn;
  for (const field of ['in-spine-ok', 'in-spine-warn']) $(field).ariaInvalid = 'false';
  showPaper();
}
function showPaper() {
  $('in-paper').value = paperName(Number($('in-grammage').value), Number($('in-volume').value), Number($('in-caliper').value)) ?? '';
}
// Presets (book.js): the trim options' values are indexes into TRIM_SIZES, the papers' their names; the empty value is "Other".
$('in-trim').append(...TRIM_SIZES.map((s, i) => new Option(`${s.name ? `${s.name}, ` : ''}${s.width} × ${s.height} mm`, i)));
$('in-paper').append(...PAPERS.map((p) => new Option(p.name, p.name)));
$('in-trim').addEventListener('change', (e) => {
  const { view, trimBoxes } = state.book;
  const size = TRIM_SIZES[e.target.value];
  const own = detectBleed(view, trimBoxes[0]); // the file's own size gets its own bleed back, uneven or per page
  const bleed = size && (namedTrim(trimSize(view, own)) === size ? own : bleedFor(view, size));
  if (!bleed) return update(); // "Other": nothing to set; update() shows the size there is
  state.book.bleed = bleed;
  $('in-bleed').value = evenBleed(bleed) ?? '';
  update();
  renderPages(); // the crop to the trim changed
});
$('in-paper').addEventListener('change', (e) => {
  const p = PAPERS.find((paper) => paper.name === e.target.value);
  if (!p) return;
  $('in-grammage').value = p.grammage;
  $('in-volume').value = p.volume;
  $('in-grammage').dispatchEvent(new Event('input')); // computes the caliper, remembers and shows it
});
showSettings(settings);
$('reset-settings').addEventListener('click', () => {
  forgetSettings(storage);
  const d = defaults();
  state.caliper = d.caliper;
  state.card = d.card;
  state.case = caseOf(d);
  state.spineOk = d.spineOk;
  state.spineWarn = d.spineWarn;
  showSettings(d);
  update();
});

$('in-bleed').addEventListener('input', (e) => {
  if (typeBleed(state.book, e.target.value)) renderPages(); // the crop to the trim changed
});
for (const id of ['in-grammage', 'in-volume']) {
  $(id).addEventListener('input', () => {
    const [grammage, volume] = [Number($('in-grammage').value), Number($('in-volume').value)];
    const c = round(caliper(grammage, volume), 1);
    // empty or zero while retyping; two negatives make a positive caliper; a huge g/m² one that rounds to
    // Infinity, which storage would drop
    if (!(grammage > 0 && volume > 0 && Number.isFinite(c))) return;
    state.caliper = $('in-caliper').value = c;
    remember({ grammage, volume, caliper: state.caliper });
    showPaper();
    update();
  });
}
$('in-caliper').addEventListener('input', (e) => {
  if (!(Number(e.target.value) > 0)) return;
  state.caliper = Number(e.target.value);
  remember({ caliper: state.caliper });
  showPaper();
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
  if (!state.book || !scene || $('wizard').open) return;
  e.preventDefault();
  if (held(e)) return;
  act();
});

$('file').addEventListener('change', (e) => {
  const files = [...e.target.files];
  e.target.value = ''; // browsers fire no change for the file already picked, e.g. a re-exported book.pdf
  if (files.length) load(files);
});
$('drop').addEventListener('dragover', () => $('drop').classList.add('over'));
$('drop').addEventListener('dragleave', () => $('drop').classList.remove('over'));
// The whole page takes the drop, so a near miss doesn't make the browser open the PDF itself.
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => {
  e.preventDefault();
  $('drop').classList.remove('over');
  if (e.dataTransfer.files.length) load(e.dataTransfer.files);
});

// What the files were taken as, under the drop zone, with the Setup… button that reopens the wizard.
const ROLE = { interior: 'Interior', cover: 'Cover', combined: 'Interior and cover in one file' };
const CASE = {
  A: 'Interior and cover (case A).',
  B: 'Interior only (case B): shown without a cover, page 1 on the front.',
  C: 'Cover and interior in one file (case C).',
  cover: 'A cover only: add the interior to see the book.',
};
function showFiles() {
  $('files-taken').hidden = !bookCase(); // the last drop's files may all be gone: a removed cover
  $('files-text').textContent = CASE[bookCase()] ?? '';
  // Two files are an interior and a cover; any other pair makes no book together.
  const odd = state.files.length > 1 && state.files.map((f) => f.role).sort().join('+') !== 'cover+interior';
  $('wizard-case').textContent = odd ? 'These files make no book together: say what each one is.' : CASE[bookCase()] ?? '';
  $('wizard-case').dataset.status = odd ? 'warn' : '';
}
// The wizard's list of the files, each with a select for its role: built when the files change, not on every
// update, so a select being used keeps focus.
function listFiles() {
  $('wizard-list').replaceChildren(...state.files.map((f, i) => {
    const li = document.createElement('li');
    const size = f.sizes[0].size;
    li.innerHTML = '<label><span></span><select autocomplete="off"></select></label>';
    li.querySelector('span').textContent = `${f.name}: ${f.info.pages} ${f.info.pages === 1 ? 'page' : 'pages'}, ${fmt(size.width)} × ${fmt(size.height)} mm`;
    const select = li.querySelector('select');
    select.dataset.file = i;
    select.append(...Object.entries(ROLE).map(([role, text]) => {
      const o = new Option(text, role, false, role === f.role);
      // A cover has one or two pages; a combined file starts with a cover spread.
      o.disabled = role === 'cover' ? f.info.pages > 2 : role === 'combined' && !coverPages(f.sizes);
      return o;
    }));
    select.setAttribute('aria-label', `${f.name} is`);
    return li;
  }));
}
$('wizard-list').addEventListener('change', (e) => {
  const f = state.files[e.target.dataset.file];
  f.role = e.target.value;
  apply(state.files);
});

// The setup wizard (PLAN.md section 2): five steps, each showing the panel's own sections, moved into the
// dialog while it is open and back to their place in the panel after, so they keep their handlers and state.
const STEPS = [
  { title: 'Files', parts: ['wizard-files'] },
  { title: 'Detected geometry', parts: ['result', 'cover', 'settings', 'cover-settings'] },
  { title: 'Binding', parts: ['binding', 'wizard-unbound'] },
  { title: 'Paper', parts: ['paper', 'result', 'wizard-no-block'] },
  { title: 'Result', parts: ['result', 'cover'] },
];
const homes = new Map(); // part → the comment marking its place outside the wizard
for (const id of new Set(STEPS.flatMap((s) => s.parts))) {
  const mark = document.createComment(id);
  $(id).before(mark);
  homes.set(id, mark);
}
let step = 0;
function sendHome() {
  for (const [id, mark] of homes) mark.after($(id));
}
function showStep(n) {
  step = n;
  sendHome();
  const { title, parts } = STEPS[n];
  $('wizard-title').textContent = `Setup, ${n + 1} of ${STEPS.length}: ${title}`;
  $('wizard-body').append(...parts.map((id) => $(id)));
  $('wizard-unbound').hidden = !!state.cover;
  $('wizard-no-block').hidden = !!state.book;
  $('wizard-back').disabled = n === 0;
  $('wizard-next').textContent = n === STEPS.length - 1 ? 'Show the book' : 'Next';
  ($('wizard-body').querySelector('select, input:not([type=radio]), input:checked') ?? $('wizard-next')).focus();
}
function openWizard() {
  wizardSeen = true;
  if (!$('wizard').open) $('wizard').showModal();
  showStep(0);
}
// The sections go home as the wizard closes, not in its close event, which comes a task later: by then a
// field may already be in use in the panel.
function closeWizard() {
  sendHome();
  $('wizard').close();
}
$('wizard-skip').addEventListener('click', (e) => {
  e.preventDefault();
  closeWizard();
});
$('wizard').addEventListener('cancel', (e) => { // Escape
  e.preventDefault();
  closeWizard();
});
$('setup').addEventListener('click', openWizard);
$('wizard-back').addEventListener('click', () => showStep(Math.max(0, step - 1)));
$('wizard-next').addEventListener('click', () => (step === STEPS.length - 1 ? closeWizard() : showStep(step + 1)));
// Enter in a field is Next.
$('wizard-form').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('input')) {
    e.preventDefault();
    $('wizard-next').click();
  }
});
