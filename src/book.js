// Book measurements from page geometry and paper. Pure functions, millimetres throughout.
// Results are exact; round only where they are shown.

export const PT = 25.4 / 72; // mm per PDF point

export const DEFAULTS = Object.freeze({
  bleed: 3, // mm on every edge, common European prepress practice
  grammage: 90, // g/m², typical uncoated book paper
  volume: 1.3, // bulk; caliper µm = g/m² × volume
});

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

// The pages facing up with `k` leaves turned (0 = closed front up, sheets(pages) = closed back up).
// The left page is the back of the last leaf turned, the right the front of the next; null where none.
export const spread = (k, pages) => ({
  left: k > 0 ? leafPages(k - 1, pages).back : null,
  right: k < sheets(pages) ? leafPages(k, pages).front : null,
});

// Which page each face of the two stacks shows with `k` leaves turned: the spread on top, page 1 under the
// left stack and the last page under the right one; null for a face that isn't there or is blank.
export function faces(k, pages) {
  const { left, right } = spread(k, pages);
  const last = spread(sheets(pages), pages).left;
  return { leftTop: left, rightTop: right, leftBottom: k > 0 ? 1 : null, rightBottom: k < sheets(pages) ? last : null };
}

// "p. 1", "pp. 42–43", "p. 120"; an odd book closed back up shows its last leaf's blank back.
export function spreadLabel(k, pages) {
  const { left, right } = spread(k, pages);
  if (left && right) return `pp. ${left}–${right}`;
  return left || right ? `p. ${left ?? right}` : 'Blank back';
}

// Pages to have rendered with `k` leaves turned, most important first: the spread in view, then the pages on
// the leaves that turn next either way, two leaves deep. Blank pages are left out.
export function pagesNear(k, pages) {
  const { left, right } = spread(k, pages);
  const list = [left, right];
  for (let d = 0; d < 2; d++) {
    for (const i of [k + d, k - 1 - d]) {
      if (i >= 0 && i < sheets(pages)) list.push(...Object.values(leafPages(i, pages)));
    }
  }
  return [...new Set(list.filter(Boolean))];
}

// The pages on each face of the book with leaves 0 … a − 1 on the left and b … last on the right: b = a (`a`
// leaves turned) when no leaf is turning, b = a + 1 while leaf a turns. The spread on top, page 1 under the
// left stack, the last page under the right one, and the turning leaf's two pages; null for a face that isn't
// there or is blank.
export function faces(a, pages, b = a) {
  const n = sheets(pages);
  const turning = b > a ? leafPages(a, pages) : { front: null, back: null };
  return {
    leftTop: a > 0 ? leafPages(a - 1, pages).back : null,
    rightTop: b < n ? leafPages(b, pages).front : null,
    leftBottom: a > 0 ? 1 : null,
    rightBottom: b < n ? leafPages(n - 1, pages).back : null,
    leafFront: turning.front,
    leafBack: turning.back,
  };
}
