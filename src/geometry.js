// The book block in 3D: pure functions, millimetres, coordinates as in PLAN.md section 5.
// The book lies on the table (z up), spine along the y axis at x = 0, head toward +y.
// Closed with the front up: page 1 faces +z, the last page faces −z.

export const center = (box) => box.min.map((v, i) => (v + box.max[i]) / 2);
export const size = (box) => box.max.map((v, i) => v - box.min[i]);
export const thickness = (box) => (box ? size(box)[2] : 0); // 0 for no box

// Camera distance from a face's centre so a w × h face fits a perspective view
// with vertical field of view `fov` (degrees) and the given aspect (width / height), with some margin.
export function fitDistance(w, h, fov, aspect, margin = 1.15) {
  const half = Math.tan((fov * Math.PI) / 360);
  return (margin * Math.max(h, w / aspect)) / (2 * half);
}

// Camera views of the book as `stacks` gives it, each the camera position, the point it looks at and its
// up vector, the head always up (+y). Seen like a book in the hand:
// - front: square on to page 1 with the spine left. Page 1 faces up on the closed book, and faces the table
//   under the left stack once a leaf is turned.
// - back: square on to the last page with the spine right, under the right stack or up on the left one.
// - spine: the spine with the front on the right, only while the book is closed (null when open).
// - open: straight down on the whole book, the spread when it is open.
export function presets(st, fov, aspect) {
  // The stacks as scene.js bends them at the spine: each side's bottom leaf starts its bound edge (binding xB)
  // out from the spine, so the book is that much wider than the flat boxes.
  const b = restBinding(st);
  const left = st.left && { min: [st.left.min[0] - b.left.xB, ...st.left.min.slice(1)], max: st.left.max };
  const right = st.right && { min: st.right.min, max: [st.right.max[0] + b.right.xB, ...st.right.max.slice(1)] };
  const up = [0, 1, 0];
  // Look along `axis` from the `sign` side of `box`, fitting its face `faceW` wide.
  const at = (box, axis, sign, faceW) => {
    const c = center(box);
    const s = size(box);
    const p = [...c];
    p[axis] += sign * (s[axis] / 2 + fitDistance(faceW, s[1], fov, aspect));
    return { position: p, target: c, up };
  };
  const whole = {
    min: (left ?? right).min.map((v, i) => Math.min(v, (right ?? left).min[i])),
    max: (right ?? left).max.map((v, i) => Math.max(v, (left ?? right).max[i])),
  };
  const closed = !left || !right;
  const width = (b) => size(b)[0];
  return {
    front: left ? at(left, 2, -1, width(left)) : at(right, 2, +1, width(right)),
    back: right ? at(right, 2, -1, width(right)) : at(left, 2, +1, width(left)),
    // The spine is at x = 0: the −x face of a book closed on the right, the +x face of one closed on the left.
    spine: closed ? (right ? at(right, 0, -1, thickness(right)) : at(left, 0, +1, thickness(left))) : null,
    open: at(whole, 2, +1, width(whole)),
  };
}

// The items of the book from the front (PLAN.md section 5): the front cover, `leaves` paper leaves `sheet` mm
// thick and the back cover, the covers `card` mm thick; without a cover (card null) only the leaves. Items
// 0 … a − 1 lie turned on the left and b … last on the right: b = a when none is turning, b = a + 1 while item
// a turns. Each side lists its layers bottom up, each [z0, z1] in mm or null where the side has none, and its
// thickness h. The left side has the front cover at its bottom and the back cover on top once that is turned
// too; the right side the back cover at its bottom and the front cover on top while the book is closed.
export function sides(leaves, sheet, card, a, b = a) {
  const cover = card != null; // not card's thickness: a card typed as 0 mm is still a cover
  const n = cover ? leaves + 2 : leaves;
  const side = (front, back, count, frontFirst) => {
    let z = 0;
    const layer = (on, t) => (on ? [z, (z += t)] : null);
    const bottom = layer(frontFirst ? front : back, card);
    const paper = layer(count > 0, count * sheet);
    const top = layer(frontFirst ? back : front, card);
    return { h: z, leaves: paper, front: frontFirst ? bottom : top, back: frontFirst ? top : bottom };
  };
  const covered = (lo, hi) => ({ front: cover && lo === 0 && hi > 0, back: cover && hi === n && lo < n });
  const l = covered(0, a);
  const r = covered(b, n);
  return {
    left: side(l.front, l.back, a - l.front - l.back, true),
    right: side(r.front, r.back, n - b - r.front - r.back, false),
  };
}

// The book with items 0 … a − 1 on the left and b … last on the right (sides), each side one box over its
// whole thickness, covers included, null when it has nothing; both lie on the table and meet at the spine.
// These are the flat stacks: scene.js bends them at the spine as binding gives it, and presets frames them bent.
// `layers`: the sides they are made of, for scene.js to draw.
export function stacks(trim, leaves, sheet, a, card = null, b = a) {
  const s = sides(leaves, sheet, card, a, b);
  const side = (x0, x1, h) => (h > 0 ? { min: [x0, -trim.height / 2, 0], max: [x1, trim.height / 2, h] } : null);
  return { left: side(-trim.width, 0, s.left.h), right: side(0, trim.width, s.right.h), layers: s };
}

// The stacks as the views frame them with a hardcover's boards, which stand `square` mm past the pages at
// head, tail and fore-edge.
export function withSquares(st, square) {
  const grow = (b, out) => b && {
    min: [b.min[0] - (out < 0 ? square : 0), b.min[1] - square, b.min[2]],
    max: [b.max[0] + (out > 0 ? square : 0), b.max[1] + square, b.max[2]],
  };
  return { ...st, left: grow(st.left, -1), right: grow(st.right, 1) };
}

// Where a hardcover's board lies on book `trim`, case `c` (cover.js hardcover): { from, to } mm from the spine
// across and its height. A hinge wider than the board leaves it no width, as in cover.js coverRegions.
export const boardExtent = (trim, c) => ({ from: c.hinge, to: Math.max(c.hinge, trim.width + c.square), height: trim.height + 2 * c.square });

export const LEAF_SEGMENTS = 40;
export const CURL = 0.6; // radians the fore-edge runs ahead of the hinge mid-turn
export const CARD_CURL = CURL / 3; // a paperback cover: card is stiffer than paper

// Cross-section of a leaf `width` mm wide turning over the spine: t = 0 lies flat on the right, t = 1 flat
// on the left. Points [x, z] from the hinge to the fore-edge, relative to the hinge. The base angle goes
// 0 → π and each segment is turned a little further than the one before, most mid-turn, so the paper bends
// and the fore-edge leads. No segment passes π, so the leaf never dips below its hinge. A turn back to the
// right runs t from 1 to 0 with `-curl`, so the fore-edge leads that way too.
export function leafCurve(t, width, curl = CURL) {
  const base = Math.PI * t;
  const bend = curl * Math.sin(Math.PI * t);
  const step = width / LEAF_SEGMENTS;
  const points = [[0, 0]];
  for (let i = 0; i < LEAF_SEGMENTS; i++) {
    const a = Math.min(Math.PI, base + (bend * (i + 0.5)) / LEAF_SEGMENTS);
    const [x, z] = points[i];
    points.push([x + step * Math.cos(a), z + step * Math.sin(a)]);
  }
  return points;
}

// How much light reaches an open page `d` mm from the spine, as a factor on its colour: the paper curves down
// into the gutter there, so it gets darker the closer it is, by up to GUTTER_DARK at the spine and not at all
// beyond GUTTER_MM. A factor on linear light: 0.8 shows as about 0.9 of the sRGB colour on screen.
export const GUTTER_MM = 12;
export const GUTTER_DARK = 0.2;
export const gutterShade = (d) => 1 - GUTTER_DARK * Math.max(0, 1 - d / GUTTER_MM) ** 2;

// How much of the gutter shading leaf `leaf` of `leaves` takes `t` into its turn (leafCurve): that of the page
// it lies on, faded from the right to the left. A page lies open, so shaded, when the other side has leaves too.
export const leafShade = (leaf, leaves, t) => (leaf > 0 ? 1 - t : 0) + (leaf < leaves - 1 ? t : 0);

const GUTTER_RISE = 2; // the paper runs flat after this many times the height it climbs or falls (binding)

// The bound edge of the book seen from the tail (PLAN.md section 5), for stacks `left` and `right` mm thick
// (0 for none) of pages `width` mm wide. Every leaf is glued to the spine, a strip as wide as the block is
// thick. The gutter is the point on it between the two stacks' top pages, at height `g`: at the top of the
// block when it is closed, on the table when it lies open in the middle, sliding between as the leaves turn.
// From there the spine runs in a straight line down to each stack's bottom leaf (an arm as long as the stack
// is thick, straight down when the stack is thinner than the gutter is high, else slanting out to the
// table): `xB` out from the spine and `zB` up. Within `D` mm of the spine a side's paper runs from its bound
// edge to where it lies flat (sidePoint), at the fore-edge at the latest.
// shortcut: straight arms and a fixed curve, not paper physics, and a page keeps its width across the table
// where it climbs, so it is drawn longer than the paper (PLAN.md section 5); the realistic gutter after v1
// replaces it.
export function binding(left, right, width) {
  const total = left + right;
  const g = total ? (right - left) ** 2 / total : 0;
  const side = (h) => {
    const zB = Math.max(0, g - h);
    const xB = Math.sqrt(Math.max(0, h * h - (g - zB) ** 2));
    return { h, xB, zB, D: Math.min(GUTTER_RISE * Math.abs(g - h), width) };
  };
  return { g, left: side(left), right: side(right) };
}

// A point in a side of the book (binding: `g` and one side `s`) seen from the tail, `d` mm along the paper
// from the spine and `u` of the way up through the stack (0 its bottom leaf, 1 its top page): [x away from
// the spine, z]. The top page runs from the gutter, the bottom leaf from its bound edge, each in a quarter
// sine to where it lies flat; the leaves between follow in proportion.
export function sidePoint(g, s, d, u) {
  const c = d >= s.D ? 0 : 1 - Math.sin((Math.PI / 2) * (d / s.D)); // 1 at the spine, 0 from D on
  const [x0, z0] = [s.xB + d, s.zB * c];
  const [x1, z1] = [d, s.h + (g - s.h) * c];
  return [x0 + (x1 - x0) * u, z0 + (z1 - z0) * u];
}

// The cover's spine panel seen from the tail, on the book bound as binding `b` gives it: the glued edge of the
// block from the left side's bottom leaf up to the gutter and down to the right side's, [x, z] points. Its
// first point is the front cover's edge and its last the back cover's; it is as long as the book is thick.
// Closed, one side is empty and its arm has no length: the panel stands upright at the spine.
export const spinePath = (b) => [[-b.left.xB, b.left.zB], [0, b.g], [b.right.xB, b.right.zB]];

// A hardcover's case spine on binding `b`, seen from the tail as spinePath is: the case is stiff and the block
// hangs free in it (a hollow back), so it doesn't bend with the block's spine. A straight panel as long as the
// book is thick (spinePath's length), centred between spinePath's ends (raised off the table if need be) and
// along the line from one to the other: upright at the spine when the book is closed, as spinePath is, and
// flat under the gutter when it lies open, the block's spine curving above it. Three points, front cover's
// edge first, as spinePath gives.
// shortcut: the boards are placed from the block, not the case, so open off the middle an end can pass a
// board's joint, by up to about 15% of the book's thickness less the hinge, into the board's face on the table,
// the hinges' artwork stretches or squeezes with the gap they span, and barely open, lifted off the table, the
// block's edges poke through it (PLAN.md section 5, Case spine). Upgrade by placing the boards from the case.
export function caseSpine(b) {
  const path = spinePath(b);
  const s = b.left.h + b.right.h; // spinePath's length: each arm is as long as its side is thick
  const [p, q] = [path[0], path[2]];
  const chord = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const [dx, dz] = chord ? [(q[0] - p[0]) / chord, (q[1] - p[1]) / chord] : [0, -1];
  // Centred between the ends, but never below the table.
  const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 + Math.max(0, (Math.abs(dz) * s) / 2 - (p[1] + q[1]) / 2)];
  return [[m[0] - (dx * s) / 2, m[1] - (dz * s) / 2], m, [m[0] + (dx * s) / 2, m[1] + (dz * s) / 2]];
}

// A hardcover's hinge on binding `b`, from the spine panel's end `p` (caseSpine) to the joint's edge of board
// `name` ('front' or 'back'), `hinge` mm from the spine on its outer face: that edge and the hinge's middle,
// sunk half the board's thickness `board` toward the block, [x, z]. `layers` as sides gives them. A board on
// neither side is turning: `turning` is { joint, t }, the joint's edge of the turning board (boardLine's first
// point) `t` into its turn, and its hinge runs straight to the outer face there, or has no length without it.
export function hingePoints(b, layers, name, p, hinge, board, turning = null) {
  const side = layers.left[name] ? 'left' : layers.right[name] ? 'right' : null;
  const middle = (q, [nx, nz]) => [(q[0] + p[0]) / 2 - (nx * board) / 2, (q[1] + p[1]) / 2 - (nz * board) / 2];
  if (!side) {
    if (!turning) return [p, p];
    // The board is drawn by its upper face, its outer one at the start of the turn and its inner one at the
    // end; `n` points out of its outer face.
    const { joint, t } = turning;
    const [dir, over] = name === 'front' ? [1, t] : [-1, 1 - t];
    const n = [-dir * Math.sin(Math.PI * t), dir * Math.cos(Math.PI * t)];
    const q = [joint[0] + over * board * n[0], joint[1] + over * board * n[1]];
    return [q, middle(q, n)];
  }
  const [z0, z1] = layers[side][name];
  const outer = z0 === 0 ? 0 : z1; // a board at the bottom of its side faces the table, one on top faces up
  const [x, z] = sidePoint(b.g, b[side], hinge, outer / b[side].h);
  const q = [side === 'left' ? -x : x, z];
  return [q, middle(q, [0, outer ? 1 : -1])];
}

// Texture u at each point of the spine panel (scene.js): the front board's end of its hinge, the hinge's
// middle, the three points of spinePath `path`, the back hinge's middle and its board's end, across the
// region cover.js coverRegions gives as spinePanel, back cover's side (u 0) to the front's. The spine shows
// at true size along its length; each hinge of a hardcover's case `c` (cover.js hardcover; null for a
// paperback) its own width and half the printer's allowance, the case's slack at the joints: the region's
// spine counts the allowance, the path does not.
export function spineU(path, c) {
  const g = c ? c.hinge + c.allowance / 2 : 0;
  const first = Math.hypot(path[1][0] - path[0][0], path[1][1] - path[0][1]);
  const s = first + Math.hypot(path[2][0] - path[1][0], path[2][1] - path[1][1]) || 1;
  return [s + 2 * g, s + 1.5 * g, s + g, g + s - first, g, g / 2, 0].map((mm) => mm / (s + 2 * g));
}

// The book at rest as `stacks` gives it ({ left, right }, null where a side is empty), bound at the spine.
export function restBinding({ left, right }) {
  const one = left ?? right; // none while the only leaf turns
  return binding(thickness(left), thickness(right), one ? size(one)[0] : 0);
}

// The book `t` into turning a leaf `sheet` mm thick (leafCurve) between stacks `left` and `right` mm thick
// without it, pages `width` mm wide: bound as if t of the leaf lay on the left, so it starts and ends bound
// as the book at rest. The stacks keep their own leaves, the bottom of each side; the leaf is its top page
// (leafBase).
export const turnBinding = (left, right, sheet, t, width) =>
  binding(left + t * sheet, right + (1 - t) * sheet, width);

// Cross-section of a hardcover's board turning on binding `b` (turnBinding), `t` into its turn, lying where
// boardExtent puts it ({ from, to } mm from the spine): turning about the gutter like a leaf with no curl
// (leafCurve, on leafBase) at its joint and its fore-edge, and straight between them, as board doesn't bend.
// LEAF_SEGMENTS + 1 points [x, z], joint first.
export function boardLine(b, t, { from, to }) {
  const [c, s] = [Math.cos(Math.PI * t), Math.sin(Math.PI * t)];
  const end = (d) => [d * c, leafBase(b, d, t) + d * s];
  const [p, q] = [end(from), end(to)];
  return Array.from({ length: LEAF_SEGMENTS + 1 }, (_, i) => p.map((v, k) => v + ((q[k] - v) * i) / LEAF_SEGMENTS));
}

// Height of the turning leaf `s` mm from its hinge, `t` into its turn (leafCurve), on the book as
// turnBinding gives it: the top page on the right, blended into the top page on the left. Its hinge stays
// at the gutter.
export const leafBase = (b, s, t) => (1 - t) * sidePoint(b.g, b.right, s, 1)[1] + t * sidePoint(b.g, b.left, s, 1)[1];
