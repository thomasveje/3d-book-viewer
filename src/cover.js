// A cover measured against its book (PLAN.md sections 3 and 4). Pure functions, millimetres.
// `cover` and `trim` are trim sizes { width, height }: the cover's whole spread and one interior page.
import { blockThickness, DEFAULTS, detectBleed } from './book.js';

// The cover's material and how it sits on the block (PLAN.md section 3), mm. A paperback is card as large as
// the trim. A hardcover is boards `board` thick on a case wrap: each board stands `square` past the pages at
// head, tail and fore-edge and starts at the joint, `hinge` from the spine, so hinge and board are as wide as
// trim + square; `wrap` folds round the boards; `allowance` is what the printer adds to the spine. Its
// endpapers put a flyleaf of the interior's paper on either side of the block.
export const paperback = (card) => ({ hard: false, board: card, square: 0, hinge: 0, wrap: 0, allowance: 0 });
export const hardcover = (b = {}) => ({
  hard: true, board: DEFAULTS.board, square: DEFAULTS.square, hinge: DEFAULTS.hinge, wrap: DEFAULTS.wrap, allowance: DEFAULTS.allowance, ...b,
});
// The regions of a hardcover's board edges, the wrap round them (coverRegions).
export const BOARD_EDGES = ['frontFore', 'frontHead', 'frontTail', 'backFore', 'backHead', 'backTail'];
const PLAIN = paperback(0); // where only the layout of the spread counts, not the card's thickness

// The flyleaves' thickness, mm: one leaf of the interior's paper on either side of a hardcover's block.
const flyleaves = (caliperUm, b) => (b.hard ? (2 * caliperUm) / 1000 : 0);

// The spine the cover was designed for: what is left of the spread between the back and the front (and, on a
// case wrap, the wraps, boards and hinges).
export const designedSpine = (cover, trim, b = PLAIN) => cover.width - 2 * b.wrap - 2 * (trim.width + b.square);

// The spine of a block `block` mm thick: the block, the flyleaves, the card or boards on either side and the
// allowance.
export const spineFor = (block, caliperUm, b) => block + flyleaves(caliperUm, b) + 2 * b.board + b.allowance;

// The spine the paper gives.
export const expectedSpine = (pages, caliperUm, b) => spineFor(blockThickness(pages, caliperUm), caliperUm, b);

// A sheet as thick as the cover's designed spine leaves each leaf of paper, mm: the spine less the card or
// boards and the allowance, shared by the block's sheets and a hardcover's flyleaves (flyleaves of 1 mm sheets
// is their count), so spineFor(sheets × it, it in µm, b) gives back the designed spine. Null when that leaves
// no room for paper.
export function sheetFromCover(designed, sheets, b) {
  const paper = designed - spineFor(0, 0, b);
  return paper > 0 ? paper / (sheets + flyleaves(1000, b)) : null;
}

// 'ok', 'warn' or 'error' for a spine `difference` mm off: within ±`ok` mm, within ±`warn` mm, beyond.
// Graded to 0.01 mm, so a cover exactly on a limit is not tipped over it by the point-to-mm float noise.
export function spineStatus(difference, ok = DEFAULTS.spineOk, warn = DEFAULTS.spineWarn) {
  const d = Math.round(Math.abs(difference) * 100) / 100;
  return d <= ok ? 'ok' : d <= warn ? 'warn' : 'error';
}

// The check report: designed against expected spine, and the cover's height (less a case wrap's wraps)
// against the trim's (with a hardcover's squares). `ok` and `warn` are the printer's tolerance, the defaults
// unless the user set their own.
export function spineCheck(cover, trim, pages, caliperUm, b, ok, warn) {
  const designed = designedSpine(cover, trim, b);
  const expected = expectedSpine(pages, caliperUm, b);
  const difference = designed - expected;
  const heightDifference = cover.height - 2 * b.wrap - (trim.height + 2 * b.square);
  return { designed, expected, difference, status: spineStatus(difference, ok, warn), heightDifference };
}

// Where each panel's artwork is on the cover, for a book whose spine is `spine` mm wide in 3D: rectangles
// { x: [x0, x1], y: [y0, y1] } in mm from the bottom left of the cover's trim. The panels are centred on the
// spread, at true size: a spine narrower than designed takes the panels into the spine artwork, as in print,
// and a cover taller than the book is cut at head and tail, never stretched. A wider spine or a shorter cover
// takes the rectangles past the cover's artwork (below 0 or beyond its size): there the card is bare, as in print.
// The back and front are the card, or the boards (trim + square − hinge wide, trim + 2 × square tall), with
// the hinges between them and the spine; a paperback's hinges have no width. A board's edges are the strips
// of the wrap just outside it (frontFore, frontHead, frontTail and the back's).
// The inside spread (page 2) is the outside mirrored: the inside front cover in the back's place on its left,
// the inside back in the front's on its right. Pass page 2's own trim size as `cover` for it: a file may give
// it another size or bleed.
export function coverRegions(cover, trim, spine, b = PLAIN) {
  const xc = cover.width / 2;
  const height = trim.height + 2 * b.square;
  const width = Math.max(0, trim.width + b.square - b.hinge); // a hinge wider than the boards leaves them none
  const y = [(cover.height - height) / 2, (cover.height + height) / 2];
  const box = (x0, x1) => ({ x: [x0, x1], y });
  const [s0, s1] = [xc - spine / 2, xc + spine / 2];
  const back = box(s0 - b.hinge - width, s0 - b.hinge);
  const front = box(s1 + b.hinge, s1 + b.hinge + width);
  // The strips of the wrap just outside each board, as wide as it is thick: the material folded round its
  // fore-edge, head and tail.
  const t = b.board;
  const edges = (name, x, fore) => ({ [`${name}Fore`]: { x: fore, y }, [`${name}Head`]: { x, y: [y[1], y[1] + t] }, [`${name}Tail`]: { x, y: [y[0] - t, y[0]] } });
  return {
    back, backHinge: box(s0 - b.hinge, s0), spine: box(s0, s1), frontHinge: box(s1, s1 + b.hinge), front, insideFront: back, insideBack: front,
    spinePanel: box(s0 - b.hinge, s1 + b.hinge), // what the 3D spine panel shows: the spine and its hinges
    ...edges('front', front.x, [front.x[1], front.x[1] + t]), ...edges('back', back.x, [back.x[0] - t, back.x[0]]),
  };
}

// The inside of a hardcover's case `b` as seen from inside, both boards side by side as an inside spread: the
// inside front cover on the left, the inside back on the right, each board's size, mm from the bottom left.
// Plain endpaper (the pastedown, trim size, glued from the joint) but for the turn-ins it leaves bare, a square
// wide at head, tail and fore-edge: the wrap folded over the board, beyond the strip round its edge. `regions`:
// coverRegions of the case's outside. { width, height, bands }: each band copies rectangle `from` of the
// outside spread to `to` of this one, mirrored across (flipX) and up (flipY) as the fold turns it over.
export function turnIns(regions, b) {
  const { front, back } = regions;
  const [w, h, t, s] = [front.x[1] - front.x[0], front.y[1] - front.y[0], b.board, b.square];
  const [y0, y1] = front.y;
  const head = [y1 + t, y1 + t + s];
  const tail = [y0 - t - s, y0 - t];
  // Over the head or tail the fold turns the wrap upside down and, seen from inside, the fore-edge changes side;
  // over the fore-edge the one undoes the other.
  const ends = (x, to) => [
    { from: { x, y: head }, to: { x: to, y: [h - s, h] }, flipX: true, flipY: true },
    { from: { x, y: tail }, to: { x: to, y: [0, s] }, flipX: true, flipY: true },
  ];
  return {
    width: 2 * w,
    height: h,
    bands: [
      { from: { x: [front.x[1] + t, front.x[1] + t + s], y: front.y }, to: { x: [0, s], y: [0, h] }, flipX: false, flipY: false },
      { from: { x: [back.x[0] - t - s, back.x[0] - t], y: back.y }, to: { x: [2 * w - s, 2 * w], y: [0, h] }, flipX: false, flipY: false },
      ...ends(front.x, [0, w]),
      ...ends(back.x, [w, 2 * w]),
    ],
  };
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
