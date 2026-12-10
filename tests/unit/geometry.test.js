import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readInterior } from '../../src/pdf/read.js';
import { caliper, DEFAULTS, detectBleed, sheets, trimSize } from '../../src/book.js';
import { center, CURL, fitDistance, GUTTER_DARK, GUTTER_MM, gutterShade, hingeHeight, LEAF_SEGMENTS, leafCurve, leafRest, leafShade, presets, size, stacks } from '../../src/geometry.js';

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

it('finds page 1 and the last page wherever the leaves lie', () => {
  const trim = { width: 148, height: 210 };
  const open = stacks(trim, 60, 0.117, 21);
  const p = presets(open, 30, 1.5);
  expect(p.front.target).toEqual(center(open.left)); // page 1 faces the table under the left stack
  expect(p.front.position[2]).toBeLessThan(0);
  expect(p.back.target).toEqual(center(open.right));
  expect(p.back.position[2]).toBeLessThan(0);
  expect(p.spine).toBeNull(); // no spine to look at while open
  expect(p.open.target[0]).toBe(0); // the spread, centred on the gutter
  expect(p.open.position[2] - p.open.target[2]).toBeCloseTo(fitDistance(296, 210, 30, 1.5) + (39 * 0.117) / 2, 5); // the right stack is the higher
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

it('lays the turning leaf on top of each stack drawn without it', () => {
  const leaves = 5;
  const sheet = 0.1;
  for (let leaf = 0; leaf < leaves; leaf++) {
    const { left, right } = stacks({ width: 148, height: 210 }, leaves - 1, sheet, leaf);
    const { from, to } = leafRest(leaves, sheet, leaf);
    expect(from).toBeCloseTo((right?.max[2] ?? 0) + sheet);
    expect(to).toBeCloseTo((left?.max[2] ?? 0) + sheet);
  }
});

it('moves the hinge from one stack top to the other without cutting into either', () => {
  for (const [from, to] of [[7, 0], [0, 7], [3, 3]]) {
    expect(hingeHeight(0, from, to)).toBe(from);
    expect(hingeHeight(1, from, to)).toBeCloseTo(to);
    for (let t = 0; t <= 1; t += 0.05) {
      // Over the right stack in the first half of the turn, over the left in the second.
      expect(hingeHeight(t, from, to)).toBeGreaterThanOrEqual((t <= 0.5 ? from : to) - 1e-9);
    }
  }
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
