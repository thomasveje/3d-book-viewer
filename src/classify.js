// What the PDFs are, from their page sizes alone (PLAN.md section 4): an interior, a cover, or both in one
// file (case C). Pure functions, millimetres. A classification is a guess the user can change; nothing here
// is applied silently.
import { DEFAULTS, detectBleed, trimSize } from './book.js';

const SAME_MM = 0.5; // pages this close in size count as the same size
const COVER_HEIGHT_MM = 10; // a paperback's cover spread may be this much taller or shorter than the trim and still be one
const CASE_HEIGHT_MM = 80; // a hardcover's case wrap is taller by 2 × (square + wrap): up to this much

// A file as read by read.js → its pages' sizes and trims: { size, trim } per page, mm. Each page is
// trimmed by its own TrimBox, or the default bleed: a combined file's cover pages are not the interior's size.
export function pageSizes({ views, trimBoxes }) {
  return views.map((view, i) => ({
    size: trimSize(view, { left: 0, right: 0, top: 0, bottom: 0 }), // the whole page
    trim: trimSize(view, detectBleed(view, trimBoxes[i] ?? null, DEFAULTS.bleed)),
  }));
}

// An interior's pages as the viewer draws them: a page without a TrimBox takes page 1's (book.js pageBleed).
export const interiorSizes = ({ views, trimBoxes }) =>
  pageSizes({ views, trimBoxes: views.map((_, i) => trimBoxes[i] ?? trimBoxes[0]) });

const same = (a, b) => Math.abs(a.width - b.width) <= SAME_MM && Math.abs(a.height - b.height) <= SAME_MM;

// Whether a page of trim `spread` can be the cover spread of a book of trim `trim`: wider than two pages by
// more than rounding, so it leaves a spine, and about as tall, or as much taller as a case wrap is. How well
// it fits is the spine check's to say (cover.js).
export const isSpreadFor = (spread, trim) =>
  spread.width - 2 * trim.width > SAME_MM && spread.height - trim.height >= -COVER_HEIGHT_MM && spread.height - trim.height <= CASE_HEIGHT_MM;

// Whether a cover spread for a book of trim `trim` is a hardcover's case wrap, by its height: more than a
// paperback's cover could be, so it has squares and wraps round boards. A guess the user can change.
export const isCaseWrap = (spread, trim) => spread.height - trim.height > COVER_HEIGHT_MM;

// How many of a file's first pages are its cover: the outside and inside spread, or the outside alone, when
// they are spreads for the page that follows them (case C). 0 for a file that is all interior.
export function coverPages(pages) {
  const coverOf = (n) => pages.length > n && pages.slice(0, n).every((p) => isSpreadFor(p.trim, pages[n].trim));
  return coverOf(2) ? 2 : coverOf(1) ? 1 : 0;
}

// Pages `from` … `to` − 1 of a file read by read.js, as a file of their own: all of a file, or the cover or
// the interior of a combined one (case C). `first` is how many of the document's pages come before them.
export const part = (info, from, to = info.pages) => ({
  doc: info.doc, first: from, pages: to - from, view: info.views[from], views: info.views.slice(from, to), trimBoxes: info.trimBoxes.slice(from, to),
});

// "page 3" or "pages 3–122", numbered from 1: a part's pages in the panel.
export const pagesText = ({ first, pages }) => (pages === 1 ? `page ${first + 1}` : `pages ${first + 1}–${first + pages}`);

// A file on its own: 'combined' when it starts with a cover, 'cover' when it has one or two pages wider
// than tall (a spread of two pages and a spine), otherwise 'interior'.
// shortcut: a landscape interior of one or two pages reads as a cover; the user corrects it in the wizard.
export function role(pages) {
  if (coverPages(pages)) return 'combined';
  return pages.length <= 2 && pages[0].trim.width > pages[0].trim.height ? 'cover' : 'interior';
}

// The roles of the files dropped together (each a pageSizes list) and the case (PLAN.md section 1):
// 'A' interior + cover, 'B' interior only, 'C' combined, or null when the files make no book together
// (two interiors, two covers, a combined file and another): the user picks.
export function classify(files) {
  const roles = files.map(role);
  const key = [...roles].sort().join('+');
  const kase = { interior: 'B', combined: 'C', cover: null, 'cover+interior': 'A' }[key] ?? null;
  return { roles, case: kase };
}

// The flags on an interior of `pages` (interiorSizes, its first page first): an odd page count (the last leaf
// has a blank back) and the pages, numbered from 1, whose size or trim differs from page 1's: each page is
// cropped to its own TrimBox and drawn at page 1's trim (book.js pageBleed), so either difference shows wrong.
export const flags = (pages) => ({
  odd: pages.length % 2 === 1,
  mixed: pages.flatMap((p, i) => (same(p.size, pages[0].size) && same(p.trim, pages[0].trim) ? [] : [i + 1])),
});

// "; page 7 is another size", or the first few of many pages, for the panel: the book is drawn at page 1's size.
export function mixedText(mixed) {
  if (!mixed.length) return '';
  const MAX = 5;
  const list = mixed.slice(0, MAX).join(', ') + (mixed.length > MAX ? ` and ${mixed.length - MAX} more` : '');
  return `; ${mixed.length > 1 ? 'pages' : 'page'} ${list} ${mixed.length > 1 ? 'are' : 'is'} another size (mixed page sizes)`;
}
