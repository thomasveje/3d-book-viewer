import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readInterior } from '../../src/pdf/read.js';
import { blockThickness, caliper, DEFAULTS, detectBleed, trimSize } from '../../src/book.js';
import { blockBox, center, fitDistance, presets } from '../../src/geometry.js';

const size = (box) => box.max.map((v, i) => v - box.min[i]);

it('models the A5, 120-page fixture at 148 × 210 × 7.02 mm', async () => {
  const info = await readInterior(pdfjs, new Uint8Array(readFileSync('tests/fixtures/out/interior.pdf')));
  await info.doc.loadingTask.destroy();
  const trim = trimSize(info.view, detectBleed(info.view, info.trimBox));
  const box = blockBox(trim, blockThickness(info.pages, caliper(DEFAULTS.grammage, DEFAULTS.volume)));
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

it('looks square at the front, spine and back, head up', () => {
  const box = blockBox({ width: 148, height: 210 }, 7);
  const c = center(box);
  const p = presets(box, 30, 1.5);
  const dir = (v) => v.position.map((x, i) => Math.sign(Math.round(x - c[i])));
  expect(dir(p.front)).toEqual([0, 0, 1]);
  expect(dir(p.spine)).toEqual([-1, 0, 0]);
  expect(dir(p.back)).toEqual([0, 0, -1]);
  for (const v of Object.values(p)) {
    expect(v.target).toEqual(c);
    expect(v.up).toEqual([0, 1, 0]);
  }
  // Front and back are equally far from their faces; the spine view is fitted to the spine's own size.
  expect(p.front.position[2] - box.max[2]).toBeCloseTo(box.min[2] - p.back.position[2]);
  expect(box.min[0] - p.spine.position[0]).toBeCloseTo(fitDistance(7, 210, 30, 1.5));
});
