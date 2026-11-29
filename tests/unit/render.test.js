import { expect, it } from 'vitest';
import { PT } from '../../src/book.js';
import { outerPages, trimViewport } from '../../src/pdf/render.js';

it('crops an A5 page with 3 mm bleed to its trim', () => {
  const view = [0, 0, 154 / PT, 216 / PT]; // 154 × 216 mm page
  const v = trimViewport(view, { left: 3, right: 3, top: 3, bottom: 3 }, 1400);
  expect(v.height).toBe(1400);
  expect(v.width).toBe(Math.round((1400 * 148) / 210)); // 987
  expect(v.offsetX).toBeCloseTo((-3 * 1400) / 210); // the bleed falls off the canvas
  expect(v.offsetY).toBeCloseTo((-3 * 1400) / 210);
  expect(v.scale).toBeCloseTo((1400 / 210) * PT);
});

it('crops each edge by its own bleed', () => {
  const view = [10, 20, 10 + 160 / PT, 20 + 220 / PT]; // a page box not at the origin
  const v = trimViewport(view, { left: 2, right: 8, top: 6, bottom: 4 }, 2100);
  expect(v.width).toBe(1500); // 150 mm at 10 px/mm
  expect(v.offsetX).toBeCloseTo(-20);
  expect(v.offsetY).toBeCloseTo(-60); // pdf.js measures from the top
});

it('puts page 1 on the front and the last page on the back, if it is printed', () => {
  expect(outerPages(120)).toEqual({ front: 1, back: 120 });
  expect(outerPages(121)).toEqual({ front: 1, back: null }); // last leaf has a blank back
});
