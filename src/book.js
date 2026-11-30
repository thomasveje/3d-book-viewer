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
