import { expect, it } from 'vitest';
import { leafPages, sheets, spread, spreadLabel } from '../../src/book.js';

it('puts two pages on each leaf, the last back blank in an odd book', () => {
  expect(leafPages(0, 120)).toEqual({ front: 1, back: 2 });
  expect(leafPages(59, 120)).toEqual({ front: 119, back: 120 });
  expect(leafPages(60, 121)).toEqual({ front: 121, back: null });
});

it.each([
  [120, 0, null, 1, 'p. 1'],
  [120, 1, 2, 3, 'pp. 2–3'],
  [120, 21, 42, 43, 'pp. 42–43'],
  [120, 60, 120, null, 'p. 120'],
  [121, 60, 120, 121, 'pp. 120–121'],
  [121, 61, null, null, 'Blank back'],
  [1, 0, null, 1, 'p. 1'],
  [1, 1, null, null, 'Blank back'],
])('shows the right pages of %i with %i leaves turned', (pages, k, left, right, label) => {
  expect(k).toBeLessThanOrEqual(sheets(pages));
  expect(spread(k, pages)).toEqual({ left, right });
  expect(spreadLabel(k, pages)).toBe(label);
});
