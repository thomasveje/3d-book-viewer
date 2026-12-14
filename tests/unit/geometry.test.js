import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readInterior } from '../../src/pdf/read.js';
import { caliper, DEFAULTS, detectBleed, sheets, trimSize } from '../../src/book.js';
import { boardExtent, boardLine, caseSpine, center, CURL, fitDistance, GUTTER_DARK, GUTTER_MM, binding, gutterShade, hingePoints, leafBase, LEAF_SEGMENTS, leafCurve, leafShade, sidePoint, presets, restBinding, sides, size, spinePath, spineU, stacks, thickness, turnBinding, withSquares } from '../../src/geometry.js';

it('models the A5, 120-page fixture at 148 × 210 × 7.02 mm', async () => {
  const info = await readInterior(pdfjs, new Uint8Array(readFileSync('tests/fixtures/out/interior.pdf')));
  await info.doc.loadingTask.destroy();
  const trim = trimSize(info.view, detectBleed(info.view, info.trimBoxes[0]));
  const box = stacks(trim, sheets(info.pages), caliper(DEFAULTS.grammage, DEFAULTS.volume) / 1000, 0).right;
  const [w, h, t] = size(box);
  expect(w).toBeCloseTo(148, 2);
  expect(h).toBeCloseTo(210, 2);
  expect(t).toBeCloseTo(7.02, 2);
  expect(box.min[0]).toBe(0); // spine on the y axis
  expect(box.min[2]).toBe(0); // lying on the table
});

it('fits a face to the view, whichever side limits it', () => {
  // 90° field of view: half-height of the view equals the distance.
  expect(fitDistance(100, 200, 90, 1, 1)).toBeCloseTo(100);
  expect(fitDistance(400, 200, 90, 1, 1)).toBeCloseTo(200); // too wide for a square view
  expect(fitDistance(400, 200, 90, 2, 1)).toBeCloseTo(100);
});

it('looks square at the front, spine and back of the closed book, head up', () => {
  const box = stacks({ width: 148, height: 210 }, 60, 7 / 60, 0).right;
  const c = center(box);
  const p = presets({ left: null, right: box }, 30, 1.5);
  const dir = (v) => v.position.map((x, i) => Math.sign(Math.round(x - c[i])));
  expect(dir(p.front)).toEqual([0, 0, 1]);
  expect(dir(p.spine)).toEqual([-1, 0, 0]);
  expect(dir(p.back)).toEqual([0, 0, -1]);
  expect(p.open).toEqual(p.front); // closed, the whole book is its front
  for (const v of Object.values(p)) {
    expect(v.target).toEqual(c);
    expect(v.up).toEqual([0, 1, 0]);
  }
  // Front and back are equally far from their faces; the spine view is fitted to the spine's own size.
  expect(p.front.position[2] - box.max[2]).toBeCloseTo(box.min[2] - p.back.position[2]);
  expect(box.min[0] - p.spine.position[0]).toBeCloseTo(fitDistance(7, 210, 30, 1.5));
});

// Open in the middle the spine lies flat on the table, so the book is wider than its two pages by the block
// thickness: the open view fits all of it, also on a narrow canvas where the width decides.
it('frames a thick book open in the middle with its fore-edges', () => {
  const p = presets(stacks({ width: 148, height: 210 }, 500, 0.117, 250), 30, 0.5);
  const thick = 250 * 0.117;
  expect(p.open.target[0]).toBeCloseTo(0);
  expect(p.open.position[2] - p.open.target[2]).toBeCloseTo(fitDistance(296 + 2 * thick, 210, 30, 0.5) + thick / 2, 5);
});

it('finds page 1 and the last page wherever the leaves lie', () => {
  const trim = { width: 148, height: 210 };
  const open = stacks(trim, 60, 0.117, 21);
  const p = presets(open, 30, 1.5);
  const { left, right } = binding(21 * 0.117, 39 * 0.117, 148); // each side's bottom leaf starts xB out from the spine
  expect(p.front.target).toEqual(center({ min: [-148 - left.xB, -105, 0], max: open.left.max })); // page 1 faces the table under the left stack
  expect(p.front.position[2]).toBeLessThan(0);
  expect(p.back.target).toEqual(center({ min: open.right.min, max: [148 + right.xB, 105, 39 * 0.117] }));
  expect(p.back.position[2]).toBeLessThan(0);
  expect(p.spine).toBeNull(); // no spine to look at while open
  expect(p.open.target[0]).toBeCloseTo((right.xB - left.xB) / 2); // the spread, about centred on the gutter
  expect(p.open.position[2] - p.open.target[2]).toBeCloseTo(fitDistance(296 + left.xB + right.xB, 210, 30, 1.5) + (39 * 0.117) / 2, 5); // the right stack is the higher
  // Closed back up on the left: the last page faces up, the spine is the left block's +x face.
  const back = presets(stacks(trim, 60, 0.117, 60), 30, 1.5);
  expect(back.back.position[2]).toBeGreaterThan(0);
  expect(back.front.position[2]).toBeLessThan(0);
  expect(back.spine.position[0]).toBeGreaterThan(0);
});

it('splits the open book into a left and a right stack meeting at the spine', () => {
  const trim = { width: 148, height: 210 };
  const closed = stacks(trim, 60, 0.117, 0);
  expect(closed.left).toBeNull();
  expect(closed.right).toEqual({ min: [0, -105, 0], max: [148, 105, 60 * 0.117] }); // closed front up: the whole block
  const open = stacks(trim, 60, 0.117, 21);
  expect(open.left.min).toEqual([-148, -105, 0]);
  expect(open.left.max[0]).toBe(0);
  expect(open.left.max[2]).toBeCloseTo(21 * 0.117);
  expect(open.right.max[2]).toBeCloseTo(39 * 0.117);
  expect(stacks(trim, 60, 0.117, 60).right).toBeNull(); // closed back up
});

it('turns a leaf of constant width from the right to the left, the fore-edge leading', () => {
  const len = (pts) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const pts = leafCurve(t, 148);
    expect(pts[0]).toEqual([0, 0]);
    expect(len(pts)).toBeCloseTo(148); // paper bends, it doesn't stretch
    expect(Math.min(...pts.map((p) => p[1]))).toBeGreaterThanOrEqual(0); // never below its hinge
  }
  expect(leafCurve(0, 148).at(-1)).toEqual([148, 0]); // flat on the right
  const end = leafCurve(1, 148).at(-1);
  expect(end[0]).toBeCloseTo(-148);
  expect(end[1]).toBeCloseTo(0); // flat on the left
  // Mid-turn the fore-edge is past upright while the hinge end is just at it.
  const mid = leafCurve(0.5, 148);
  expect(mid.at(-1)[0]).toBeLessThan(0);
  const edge = mid.at(-1);
  const before = mid.at(-2);
  expect(Math.atan2(edge[1] - before[1], edge[0] - before[0])).toBeCloseTo(Math.PI / 2 + CURL * ((LEAF_SEGMENTS - 0.5) / LEAF_SEGMENTS));
});

it('turns a leaf back to the right with -curl, the fore-edge leading', () => {
  for (const t of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
    expect(Math.min(...leafCurve(t, 148, -CURL).map((p) => p[1]))).toBeGreaterThanOrEqual(0);
  }
  expect(leafCurve(0.5, 148, -CURL).at(-1)[0]).toBeGreaterThan(0); // mid-turn the fore-edge is already past upright
});

it('darkens an open page toward the gutter, and only near it', () => {
  expect(gutterShade(0)).toBeCloseTo(1 - GUTTER_DARK);
  expect(gutterShade(GUTTER_MM / 2)).toBeGreaterThan(gutterShade(0));
  expect(gutterShade(GUTTER_MM / 2)).toBeLessThan(1);
  expect(gutterShade(GUTTER_MM)).toBe(1);
  expect(gutterShade(100)).toBe(1);
});

it('shades a turning leaf like the page it lifts off and the page it lands on', () => {
  expect([leafShade(5, 10, 0), leafShade(5, 10, 0.5), leafShade(5, 10, 1)]).toEqual([1, 1, 1]); // open throughout
  expect([leafShade(0, 10, 0), leafShade(0, 10, 0.5), leafShade(0, 10, 1)]).toEqual([0, 0.5, 1]); // opening the book
  expect([leafShade(9, 10, 0), leafShade(9, 10, 0.5), leafShade(9, 10, 1)]).toEqual([1, 0.5, 0]); // closing it at the back
  expect([leafShade(0, 1, 0), leafShade(0, 1, 1)]).toEqual([0, 0]); // the only leaf: never open
});

const top = (b, side, d) => sidePoint(b.g, b[side], d, 1)[1];

it('keeps the closed block square', () => {
  const b = binding(0, 7, 148);
  for (const u of [0, 0.5, 1]) {
    for (const d of [0, 1, 10, 148]) expect(sidePoint(b.g, b.right, d, u)).toEqual([d, 7 * u]);
  }
});

// From the tail: the gutter sits on top of the thick stack just past the front, low in the middle, and the
// two top pages run to it from either side; past it each lies flat at its own height.
it('bends both top pages toward the gutter', () => {
  const front = binding(0.1, 6.9, 148); // pp. 2–3
  expect(front.g).toBeGreaterThan(6.5);
  expect(top(front, 'right', 0)).toBeCloseTo(front.g);
  expect(top(front, 'left', 0)).toBeCloseTo(front.g); // the first leaf climbs to the top of the block
  expect(top(front, 'left', 148)).toBeCloseTo(0.1);
  const middle = binding(3.5, 3.5, 148);
  expect(middle.g).toBe(0);
  expect(top(middle, 'left', 2)).toBeLessThan(3.5); // a valley on both sides
  expect(top(middle, 'right', 2)).toBeLessThan(3.5);
  const quarter = binding(1.75, 5.25, 148);
  expect(quarter.g).toBeLessThan(5.25);
  expect(quarter.g).toBeGreaterThan(0);
  expect(top(quarter, 'right', 100)).toBeCloseTo(5.25);
  expect(top(quarter, 'left', 100)).toBeCloseTo(1.75);
});

// However thick the block next to it, a side lies flat by its fore-edge: a thin first leaf beside a
// 1000-page block of A6 pages ends on the table, not standing up.
it('lays each side flat by the fore-edge', () => {
  for (const [l, r, width] of [[0.1, 58.4, 105], [58.4, 0.1, 105], [0.1, 100, 148]]) {
    const b = binding(l, r, width);
    expect(top(b, 'left', width)).toBeCloseTo(l, 9);
    expect(top(b, 'right', width)).toBeCloseTo(r, 9);
  }
});

// Each leaf lies above the one under it, the bottom leaf stays on or above the table, and the spine is as
// long as the block is thick, so the stacks never turn inside out.
it('keeps every stack the right way up', () => {
  for (const [l, r] of [[0.1, 6.9], [1.75, 5.25], [3.5, 3.5], [5.25, 1.75], [6.9, 0.1], [2, 50], [0.1, 100]]) {
    const b = binding(l, r, 148);
    for (const side of ['left', 'right']) {
      const s = b[side];
      expect(Math.hypot(s.xB, b.g - s.zB)).toBeCloseTo(s.h);
      for (let d = 0; d <= 148; d += 0.25) {
        const [, z0] = sidePoint(b.g, s, d, 0);
        const [, z1] = sidePoint(b.g, s, d, 1);
        expect(z0).toBeGreaterThanOrEqual(0);
        expect(z1).toBeGreaterThanOrEqual(z0 - 1e-9);
      }
    }
  }
});

// The leaf hangs from the gutter and lies on the top page under it at the ends of its turn; on the way it
// never cuts into either stack (drawn from the bottom up to its own leaves, as scene.js does).
it('turns the leaf from one top page to the other without cutting into either', () => {
  const width = 148;
  const sheet = 0.1;
  for (const [l, r] of [[0, 6.9], [0.1, 6.8], [3.4, 3.5], [6.8, 0.1], [6.9, 0], [2, 50], [0.1, 100]]) {
    for (const curl of [CURL, -CURL]) {
      for (let t = 0; t <= 1.0001; t += 0.02) {
        const b = turnBinding(l, r, sheet, t, width);
        const stackTop = (side, d) => (b[side].h ? sidePoint(b.g, b[side], d, (side === 'left' ? l : r) / b[side].h)[1] : 0);
        leafCurve(t, width, curl).forEach(([x, z], i) => {
          const s = (i * width) / LEAF_SEGMENTS;
          const under = x >= 0 ? stackTop('right', x) : stackTop('left', -x);
          expect(leafBase(b, s, t) + z).toBeGreaterThanOrEqual(under - 1e-6);
        });
      }
    }
    const b = turnBinding(l, r, sheet, 0.5, width);
    expect(leafBase(b, 0, 0.5)).toBeCloseTo(b.g);
  }
});

// At either end of its turn the leaf and both stacks lie where they lie at rest, so nothing jumps as a turn
// starts or ends, also at the gutter of a thick book.
it('starts and ends a turn as the book lies at rest', () => {
  const sheet = 0.1;
  for (const [l, r] of [[0, 49.9], [10, 39.9], [24.9, 25], [49.9, 0]]) {
    const before = binding(l, r + sheet, 148); // the leaf on the right
    const after = binding(l + sheet, r, 148);
    expect(turnBinding(l, r, sheet, 0, 148)).toEqual(before);
    expect(turnBinding(l, r, sheet, 1, 148)).toEqual(after);
    for (const d of [0, 1, 5, 20, 148]) {
      expect(leafBase(turnBinding(l, r, sheet, 0, 148), d, 0)).toBeCloseTo(top(before, 'right', d), 9);
      expect(leafBase(turnBinding(l, r, sheet, 1, 148), d, 1)).toBeCloseTo(top(after, 'left', d), 9);
    }
  }
});

describe('a book with covers', () => {
  const c = 0.3;
  const s = 0.117;
  const close = (actual, expected) => actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i]));

  it('stacks the covers outside the leaves, closed front up', () => {
    const { left, right } = sides(60, s, c, 0);
    expect(left.h).toBe(0);
    close(right.back, [0, 0.3]); // the back cover on the table
    close(right.leaves, [0.3, 7.32]);
    close(right.front, [7.32, 7.62]); // the front cover on top
    expect(right.h).toBeCloseTo(7.62); // the expected spine of the fixture
  });
  it('puts the front cover under the left side once it is turned', () => {
    const { left, right } = sides(60, s, c, 1);
    close(left.front, [0, 0.3]);
    expect(left.leaves).toBeNull();
    expect(right.front).toBeNull();
    const open = sides(60, s, c, 22); // 21 leaves turned
    close(open.left.leaves, [0.3, 0.3 + 21 * s]);
    close(open.right.leaves, [0.3, 0.3 + 39 * s]);
  });
  it('closes back up with the back cover on top of the left side', () => {
    const { left, right } = sides(60, s, c, 62);
    expect(right.h).toBe(0);
    close(left.front, [0, 0.3]);
    close(left.back, [7.32, 7.62]);
  });
  it('leaves out an item while it turns', () => {
    const front = sides(60, s, c, 0, 1); // the front cover turning
    expect(front.left.h).toBe(0);
    expect(front.right.front).toBeNull();
    expect(front.right.h).toBeCloseTo(7.32);
    const back = sides(60, s, c, 61, 62); // the back cover turning
    expect(back.left.h).toBeCloseTo(7.32);
    expect(back.right.h).toBe(0);
  });
  it('counts a cover of card typed as 0 mm thick as a cover all the same', () => {
    const { left, right } = sides(60, s, 0, 61); // the leaves turned, the back cover still on the right
    close(left.leaves, [0, 60 * s]);
    close(left.front, [0, 0]);
    close(right.back, [0, 0]);
  });
  it('is the bare block without a cover', () => {
    expect(sides(60, s, null, 21)).toEqual({
      left: { h: 21 * s, leaves: [0, 21 * s], front: null, back: null },
      right: { h: 39 * s, leaves: [0, 39 * s], front: null, back: null },
    });
    expect(stacks({ width: 148, height: 210 }, 60, s, 21)).toEqual(stacks({ width: 148, height: 210 }, 60, s, 21, null));
  });
  it('makes each side one box over its covers and leaves', () => {
    const trim = { width: 148, height: 210 };
    expect(size(stacks(trim, 60, s, 0, c).right)[2]).toBeCloseTo(7.62);
    expect(stacks(trim, 60, s, 0, c).left).toBeNull();
    expect(size(stacks(trim, 60, s, 22, c).left)[2]).toBeCloseTo(0.3 + 21 * s);
    expect(stacks(trim, 60, s, 0, c, 1).left).toBeNull(); // the front cover turning: nothing on the left yet
  });

  it('runs the spine panel along the glued edge, as long as the book is thick', () => {
    const length = (p) => p.slice(1).reduce((sum, q, i) => sum + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
    const closed = spinePath(binding(0, 7.62, 148));
    close(closed.flat(), [0, 7.62, 0, 7.62, 0, 0]); // upright at x = 0, front cover's edge on top
    const middle = spinePath(binding(3.81, 3.81, 148));
    close(middle.flat(), [-3.81, 0, 0, 0, 3.81, 0]); // flat under the gutter
    for (const [l, r] of [[0, 7.62], [0.3, 7.32], [2, 5.62], [3.81, 3.81], [7.62, 0]]) {
      expect(length(spinePath(binding(l, r, 148)))).toBeCloseTo(7.62);
    }
  });

  it("maps the cover's spine region onto the spine panel and its hinges", () => {
    close(spineU(spinePath(binding(0, 7.62, 148)), null), [1, 1, 1, 1, 0, 0, 0]); // a paperback, closed: no hinges, upright
    // A 3 + 7 mm spine with 1 mm hinges and 2 mm allowance: 14 mm of the region, front board's end (u 1) to the back's (u 0).
    close(spineU([[0, 0], [0, 3], [7, 3]], { hinge: 1, allowance: 2 }), [14, 13, 12, 9, 2, 1, 0].map((mm) => mm / 14));
  });
});

describe('a hardcover', () => {
  const close = (actual, expected) => actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i]));
  it('frames the boards, which stand a square past the pages at head, tail and fore-edge', () => {
    const st = stacks({ width: 148, height: 210 }, 62, 0.117, 2, 2.5);
    const f = withSquares(st, 3);
    expect(f.left.min).toEqual([-151, -108, 0]);
    expect(f.left.max).toEqual([0, 108, st.left.max[2]]);
    expect(f.right.min).toEqual([0, -108, 0]);
    expect(f.right.max).toEqual([151, 108, st.right.max[2]]);
    expect(withSquares(stacks({ width: 148, height: 210 }, 62, 0.117, 0, 2.5), 3).left).toBeNull();
  });

  it('lays each board from its hinge to a square past the fore-edge', () => {
    const trim = { width: 148, height: 210 };
    expect(boardExtent(trim, { hinge: 6, square: 3 })).toEqual({ from: 6, to: 151, height: 216 });
    expect(boardExtent(trim, { hinge: 160, square: 3 })).toEqual({ from: 160, to: 160, height: 216 }); // no width left
  });

  it('runs each hinge from the spine to its board, sunk half a board into the joint', () => {
    // 60 leaves, 2 flyleaves, 2.5 mm boards (12.254 mm), 6 mm hinges.
    const at = (a, b = a) => {
      const st = stacks({ width: 148, height: 210 }, 62, 0.117, a, 2.5, b);
      const bd = restBinding(st);
      const p = spinePath(bd);
      return [hingePoints(bd, st.layers, 'front', p[0], 6, 2.5), hingePoints(bd, st.layers, 'back', p[2], 6, 2.5)];
    };
    const [front, back] = at(0); // closed: the front board on top sinks down, the back one on the table up
    close(front.flat(), [6, 12.254, 3, 11.004]);
    close(back.flat(), [6, 0, 3, 1.25]);
    const [left, right] = at(32); // open in the middle: both on the table, the front one on the left
    close(left.flat(), [-12.127, 0, -9.127, 1.25]);
    close(right.flat(), [12.127, 0, 9.127, 1.25]);
    close(at(0, 1)[0].flat(), [0, 9.754, 0, 9.754]); // the front board turning: on neither side, no hinge
  });

  it('keeps the case spine straight and as wide as the book is thick', () => {
    const at = (a) => restBinding(stacks({ width: 148, height: 210 }, 62, 0.117, a, 2.5));
    const len = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
    const closed = at(0);
    const path = spinePath(closed);
    const shut = caseSpine(closed);
    close(shut[0], path[0]); // closed: upright at the spine, as the block's
    close(shut[2], path[2]);
    for (const a of [32, 60]) { // open in the middle, and near the end
      const [p, m, q] = caseSpine(at(a));
      expect(len(p, q)).toBeCloseTo(12.254); // the thickness drawn: block, flyleaves and boards
      close(m, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]); // straight
      expect(Math.min(p[1], q[1])).toBeGreaterThan(-1e-9); // never below the table
    }
    const [p, , q] = caseSpine(at(32));
    expect(q[1]).toBeCloseTo(p[1]); // flat under a book open in the middle
    const [, m, end] = caseSpine(at(60)); // near the end the block's spine folds over (spinePath); the case doesn't
    const ends = spinePath(at(60));
    expect(m[0]).toBeCloseTo((ends[0][0] + ends[2][0]) / 2); // centred between the block's edges
    close(end, [1.747, 0.913]); // tilted up toward the thin side, its front end on the table
  });

  // A known limit (PLAN.md section 5, Case spine): the boards hang from the block, so off the middle the case
  // spine can pass a board's joint, by up to about 15% of the book's thickness less the hinge.
  it("lets the case spine pass a board's joint by up to 15% of the book's thickness", () => {
    let worst = 0;
    for (let a = 1; a < 62; a++) {
      const st = stacks({ width: 148, height: 210 }, 62, 1, a, 2.5); // a 67 mm book
      const b = restBinding(st);
      const [p, , r] = caseSpine(b);
      const [q] = hingePoints(b, st.layers, 'front', p, 0, 2.5);
      const [s] = hingePoints(b, st.layers, 'back', r, 0, 2.5);
      worst = Math.max(worst, q[0] - p[0], r[0] - s[0]);
    }
    const t = thickness(stacks({ width: 148, height: 210 }, 62, 1, 0, 2.5).right);
    expect(worst).toBeGreaterThan(0.1 * t);
    expect(worst).toBeLessThan(0.15 * t);
  });

  it('turns a board straight, its hinge following its joint', () => {
    const st = stacks({ width: 148, height: 210 }, 62, 0.117, 0, 2.5, 1); // the front board off the closed book
    const extent = { from: 6, to: 151 };
    const bd = turnBinding(thickness(st.left), thickness(st.right), 2.5, 0.5, 148);
    const line = boardLine(bd, 0.5, extent);
    expect(line).toHaveLength(LEAF_SEGMENTS + 1);
    expect(line[0][0]).toBeCloseTo(0); // upright halfway
    expect(line.at(-1)[0]).toBeCloseTo(0);
    expect(line[20][1]).toBeCloseTo((line[0][1] + line.at(-1)[1]) / 2); // straight: board doesn't bend
    close(line.at(-1), [0, leafBase(bd, 151, 0.5) + 151]); // its fore-edge turning like a leaf's
    close(boardLine(bd, 0, extent)[0], [6, leafBase(bd, 6, 0)]); // flat on the right to start with
    // Its hinge runs to the board's outer face, sunk half a board toward the block, as at rest: no jump as a
    // turn starts or ends. 60 leaves, 2 flyleaves: the front turns item 0, the back item 63.
    const T = { width: 148, height: 210 };
    const hingeOf = (name, s, b, turning) => hingePoints(b, s.layers, name, spinePath(b)[name === 'front' ? 0 : 2], 6, 2.5, turning).flat();
    const resting = (name, a) => {
      const s = stacks(T, 62, 0.117, a, 2.5);
      return hingeOf(name, s, restBinding(s));
    };
    const turning = (name, t) => {
      const s = name === 'front' ? st : stacks(T, 62, 0.117, 63, 2.5, 64);
      const b = turnBinding(thickness(s.left), thickness(s.right), 2.5, t, 148);
      return hingeOf(name, s, b, { joint: boardLine(b, t, extent)[0], t });
    };
    close(turning('front', 0), resting('front', 0));
    close(turning('front', 1), resting('front', 1));
    close(turning('back', 1), resting('back', 64)); // the closed back
    close(turning('back', 0), resting('back', 63));
    close(turning('front', 0.5).slice(0, 2), [line[0][0] - 1.25, line[0][1]]); // upright: halfway through the board
    const sb = stacks({ width: 148, height: 210 }, 62, 0.117, 63, 2.5, 64); // the back board off the closed back
    const bb = turnBinding(thickness(sb.left), thickness(sb.right), 2.5, 0.5, 148);
    const back = { joint: boardLine(bb, 0.5, extent)[0], t: 0.5 };
    close(hingeOf('front', sb, bb, back), hingeOf('front', sb, bb, null)); // the front one stays with its board
  });
});
