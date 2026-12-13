// Book measurements from page geometry and paper. Pure functions, millimetres throughout.
// Results are exact; round only where they are shown.

export const PT = 25.4 / 72; // mm per PDF point

export const DEFAULTS = Object.freeze({
  bleed: 3, // mm on every edge, common European prepress practice
  grammage: 90, // g/m², typical uncoated book paper
  volume: 1.3, // bulk; caliper µm = g/m² × volume
  card: 0.3, // mm, paperback cover card, about 300 g/m²
  spineOk: 0.5, // mm a cover's spine may differ from the paper's and be OK; up to spineWarn a warning, beyond an error
  spineWarn: 1,
  // A hardcover's case (typical European case binding): greyboard thickness, the square the boards stand out
  // past the pages at head, tail and fore-edge, the hinge between spine and board, the wrap folded round the
  // boards, and what the printer adds to the spine on top of block, endpapers and boards. All mm.
  board: 2.5,
  square: 3,
  hinge: 7,
  wrap: 15,
  allowance: 0,
});

// Trim sizes, mm: ISO 216 by name and common trade formats, which have none. Starting points, not a list of what is allowed.
export const TRIM_SIZES = Object.freeze([
  { name: 'A4', width: 210, height: 297 },
  { name: 'A5', width: 148, height: 210 },
  { name: 'A6', width: 105, height: 148 },
  { name: 'B5', width: 176, height: 250 },
  { name: 'B6', width: 125, height: 176 },
  { width: 125, height: 200 },
  { width: 135, height: 215 },
  { width: 170, height: 240 },
]);

// Typical book papers: caliper = g/m² × volume. The paper's own data sheet wins.
export const PAPERS = Object.freeze([
  { name: 'Uncoated offset, 80 g/m²', grammage: 80, volume: 1.3 },
  { name: 'Uncoated offset, 90 g/m²', grammage: DEFAULTS.grammage, volume: DEFAULTS.volume },
  { name: 'Book paper, 80 g/m² at volume 1.5', grammage: 80, volume: 1.5 },
  { name: 'Bulky book paper, 80 g/m² at volume 1.8', grammage: 80, volume: 1.8 },
]);

const NAMED_MM = 0.5; // a trim this close to a named size is that size

// A listed size (portrait) turned to lie as `width` × `height` does: a landscape page has landscape sizes.
const turned = (s, width, height) => (width > height ? { width: s.height, height: s.width } : s);

// The listed size a trim { width, height } is, or undefined.
export const namedTrim = (trim) =>
  TRIM_SIZES.find((s) => {
    const t = turned(s, trim.width, trim.height);
    return Math.abs(t.width - trim.width) <= NAMED_MM && Math.abs(t.height - trim.height) <= NAMED_MM;
  });

// The bleed, as entered, that makes a page of `view` trim to `size`, turned to the page: the page less the
// size, shared out evenly left and right, and head and tail. null when the page is smaller than the size; up to NAMED_MM
// smaller, as a page rounded to whole points can be, it trims to the size with no bleed on that side.
export function bleedFor(view, size) {
  const [x0, y0, x1, y1] = view;
  const [w, h] = [(x1 - x0) * PT, (y1 - y0) * PT];
  const t = turned(size, w, h);
  const x = (w - t.width) / 2;
  const y = (h - t.height) / 2;
  if (x < -NAMED_MM / 2 || y < -NAMED_MM / 2) return null;
  const [bx, by] = [Math.max(0, x), Math.max(0, y)];
  return { left: bx, right: bx, top: by, bottom: by, edited: true };
}

// The paper preset with these values, or null: one that is typed differently is the user's own.
export const paperName = (grammage, volume, caliperUm) =>
  PAPERS.find((p) => p.grammage === grammage && p.volume === volume && Math.abs(caliper(p.grammage, p.volume) - caliperUm) < 0.05)?.name ?? null;

// Bleed per edge in mm from the page box (pdf.js `view`) and the TrimBox, both in points.
// Without a TrimBox, every edge gets the default.
export function detectBleed(view, trimBox, fallback = DEFAULTS.bleed) {
  if (!trimBox) return { left: fallback, bottom: fallback, right: fallback, top: fallback, detected: false };
  const [x0, y0, x1, y1] = view; // pdf.js has already put `view` in [x0 y0 x1 y1] order
  // The spec allows a rectangle's corners in either order, so sort the TrimBox's.
  const [t0, t1] = [trimBox[0], trimBox[2]].sort((a, b) => a - b);
  const [u0, u1] = [trimBox[1], trimBox[3]].sort((a, b) => a - b);
  const mm = (v) => Math.max(0, v * PT);
  return { left: mm(t0 - x0), bottom: mm(u0 - y0), right: mm(x1 - t1), top: mm(y1 - u1), detected: true };
}

// Bleed of page `n` (1-based) of a book { view, trimBoxes, bleed }. Each page has its own TrimBox: with no
// bleed at the gutter, right- and left-hand pages have it on opposite sides. A page without one uses page 1's;
// an edited bleed applies to every page. Pages are assumed to be page 1's size (`view`), as everywhere else.
export const pageBleed = (book, n) =>
  book.bleed.edited ? book.bleed : detectBleed(book.view, book.trimBoxes[n - 1] ?? book.trimBoxes[0]);

// Trim size in mm: page size minus the bleed on each edge.
export function trimSize(view, bleed) {
  const [x0, y0, x1, y1] = view;
  return {
    width: (x1 - x0) * PT - bleed.left - bleed.right,
    height: (y1 - y0) * PT - bleed.top - bleed.bottom,
  };
}

export const sheets = (pages) => Math.ceil(pages / 2);
export const caliper = (grammage, volume) => grammage * volume; // µm per sheet
export const blockThickness = (pages, caliperUm) => (sheets(pages) * caliperUm) / 1000; // mm

// Pages on leaf `i` (0-based, from the front). Leaf i carries pages 2i + 1 (front) and 2i + 2 (back);
// a page past the end, the back of an odd book's last leaf, is blank: null.
export function leafPages(i, pages) {
  const page = (n) => (n <= pages ? n : null);
  return { front: page(2 * i + 1), back: page(2 * i + 2) };
}

// `cover` throughout: falsy for a book without a cover, 'hardcover' for a hardcover, any other value for a
// paperback. A hardcover's endpapers put a flyleaf between each board and the block; the pastedown is glued
// to the board, a face of it (PLAN.md section 5).
// How many items each end of the book has besides the leaves: the cover, and a hardcover's flyleaf.
const ends = (cover) => (cover === 'hardcover' ? 2 : cover ? 1 : 0);

// The items of a book of `pages` from the front: with a cover the front cover, a hardcover's front flyleaf,
// the leaves, its back flyleaf and the back cover; without one the leaves alone (PLAN.md section 5).
export const items = (pages, cover = false) => sheets(pages) + 2 * ends(cover);

// The two faces of item `i`: its front faces up while it lies on the right. A leaf's are page numbers, null
// for a blank one; a cover's are 'front' and 'insideFront', 'insideBack' and 'back'; a flyleaf's 'flyleaf'.
export function itemFaces(i, pages, cover = false) {
  const n = items(pages, cover);
  if (cover && i === 0) return { front: 'front', back: 'insideFront' };
  if (cover && i === n - 1) return { front: 'insideBack', back: 'back' };
  if (ends(cover) === 2 && (i === 1 || i === n - 2)) return { front: 'flyleaf', back: 'flyleaf' };
  return leafPages(i - ends(cover), pages);
}

// The faces up with `k` items turned (0 = closed front up, items(pages, cover) = closed back up).
// The left face is the back of the last item turned, the right the front of the next; null where none.
export const spread = (k, pages, cover = false) => ({
  left: k > 0 ? itemFaces(k - 1, pages, cover).back : null,
  right: k < items(pages, cover) ? itemFaces(k, pages, cover).front : null,
});

const COVER = { front: 'Front cover', insideFront: 'Inside front cover', insideBack: 'Inside back cover', back: 'Back cover', flyleaf: 'Endpaper' };
// "p. 1", "pp. 42–43", "p. 120", "Inside front cover · p. 1", "Endpaper · p. 1", "Back cover"; an odd book
// without a cover closed back up shows its last leaf's blank back.
export function spreadLabel(k, pages, cover = false) {
  const { left, right } = spread(k, pages, cover);
  if (typeof left === 'number' && typeof right === 'number') return `pp. ${left}–${right}`;
  const names = [left, right].filter((f) => f !== null).map((f) => COVER[f] ?? `p. ${f}`);
  return names.join(' · ') || 'Blank back';
}

// Pages to have rendered with `k` items turned, most important first: the spread in view, then the pages on
// the items that turn next either way, two deep. Covers and blank pages are left out.
export function pagesNear(k, pages, cover = false) {
  const { left, right } = spread(k, pages, cover);
  const list = [left, right];
  for (let d = 0; d < 2; d++) {
    for (const i of [k + d, k - 1 - d]) {
      if (i >= 0 && i < items(pages, cover)) list.push(...Object.values(itemFaces(i, pages, cover)));
    }
  }
  return [...new Set(list.filter((f) => typeof f === 'number'))];
}

// The faces of the book with items 0 … a − 1 on the left and b … last on the right: b = a (`a` items turned)
// when none is turning, b = a + 1 while item a turns. The spread on top, the faces under the two stacks
// (page 1 or the front cover under the left one, the last page or the back cover under the right one), and
// the turning item's two faces; null for a face that isn't there or is blank.
export function faces(a, pages, b = a, cover = false) {
  const n = items(pages, cover);
  const at = (i) => itemFaces(i, pages, cover);
  const turning = b > a ? at(a) : { front: null, back: null };
  return {
    leftTop: a > 0 ? at(a - 1).back : null,
    rightTop: b < n ? at(b).front : null,
    leftBottom: a > 0 ? at(0).front : null,
    rightBottom: b < n ? at(n - 1).back : null,
    leafFront: turning.front,
    leafBack: turning.back,
  };
}

// The same place in a book with `k` items turned once its cover changes from `from` to `to` (added, removed, or
// another binding): the same leaves turned, and a closed book stays closed on the same side. Open on the inside
// front cover or a flyleaf, removing the cover closes the book front up, still on page 1; at the back, back up.
export function coverPlace(k, pages, from, to) {
  const n = sheets(pages);
  if (k === 0) return 0;
  if (k === n + 2 * ends(from)) return n + 2 * ends(to);
  const leaves = Math.max(0, Math.min(n, k - ends(from)));
  return leaves + ends(to);
}
