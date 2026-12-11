// A paperback cover measured against its book (PLAN.md sections 3 and 4). Pure functions, millimetres.
// `cover` and `trim` are trim sizes { width, height }: the cover's whole spread and one interior page.
import { blockThickness, DEFAULTS, detectBleed } from './book.js';

// The spine the cover was designed for: what is left of the spread between the back and the front.
export const designedSpine = (cover, trim) => cover.width - 2 * trim.width;

// The spine the paper gives: the block plus the card on either side of it.
export const expectedSpine = (pages, caliperUm, card) => blockThickness(pages, caliperUm) + 2 * card;

// The block as thick as the cover's designed spine leaves it, mm: the spine less the card on either side,
// or null when that leaves no room for a block.
export const blockFromCover = (designed, card) => (designed > 2 * card ? designed - 2 * card : null);

// 'ok', 'warn' or 'error' for a spine `difference` mm off: within ±`ok` mm, within ±`warn` mm, beyond.
// Graded to 0.01 mm, so a cover exactly on a limit is not tipped over it by the point-to-mm float noise.
export function spineStatus(difference, ok = DEFAULTS.spineOk, warn = DEFAULTS.spineWarn) {
  const d = Math.round(Math.abs(difference) * 100) / 100;
  return d <= ok ? 'ok' : d <= warn ? 'warn' : 'error';
}

// The check report: designed against expected spine, and the cover's height against the trim's.
// `ok` and `warn` are the printer's tolerance, the defaults unless the user set their own.
export function spineCheck(cover, trim, pages, caliperUm, card, ok, warn) {
  const designed = designedSpine(cover, trim);
  const expected = expectedSpine(pages, caliperUm, card);
  const difference = designed - expected;
  return { designed, expected, difference, status: spineStatus(difference, ok, warn), heightDifference: cover.height - trim.height };
}

// Where each panel's artwork is on the cover, for a book whose spine is `spine` mm wide in 3D: rectangles
// { x: [x0, x1], y: [y0, y1] } in mm from the bottom left of the cover's trim. The panels are centred on the
// spread, at true size: a spine narrower than designed takes the panels into the spine artwork, as in print,
// and a cover taller than the trim is cut at head and tail, never stretched. A wider spine or a shorter cover
// takes the rectangles past the cover's artwork (below 0 or beyond its size): there the card is bare, as in print.
// The inside spread (page 2) is the outside mirrored: the inside front cover in the back's place on its left,
// the inside back in the front's on its right. Pass page 2's own trim size as `cover` for it: a file may give
// it another size or bleed.
export function coverRegions(cover, trim, spine) {
  const xc = cover.width / 2;
  const y = [(cover.height - trim.height) / 2, (cover.height + trim.height) / 2];
  const box = (x0, x1) => ({ x: [x0, x1], y });
  const back = box(xc - spine / 2 - trim.width, xc - spine / 2);
  const front = box(xc + spine / 2, xc + spine / 2 + trim.width);
  return { back, spine: box(xc - spine / 2, xc + spine / 2), front, insideFront: back, insideBack: front };
}

// The bleed of page `n` of a cover { view, insideView, trimBoxes, bleed }: `view` is page 1's, `insideView`
// page 2's, and `bleed` page 1's, detected or entered. Page 2 of the same size shares page 1's bleed when it
// was entered or page 2 has no TrimBox; otherwise page 2 is measured on its own size and TrimBox (a file may
// give the inside spread no bleed), or takes the default.
export function coverPageBleed(cover, n) {
  if (n === 1) return cover.bleed;
  const sameSize = cover.insideView.every((v, i) => Math.abs(v - cover.view[i]) < 0.01);
  if (cover.bleed.edited && sameSize) return cover.bleed;
  return detectBleed(cover.insideView, cover.trimBoxes[1] ?? (sameSize ? cover.trimBoxes[0] : null));
}
