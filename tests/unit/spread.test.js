import { expect, it } from 'vitest';
import { faces, leafPages, sheets, spread, spreadLabel } from '../../src/book.js';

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

it('puts the right page on every face, settled and while a leaf turns', () => {
  expect(faces(0, 120)).toEqual({ leftTop: null, rightTop: 1, leftBottom: null, rightBottom: 120, leafFront: null, leafBack: null });
  expect(faces(21, 120)).toMatchObject({ leftTop: 42, rightTop: 43, leftBottom: 1, rightBottom: 120 });
  // Leaf 21 (pages 43 and 44) turning: 42 stays on the left, 45 shows on the right beneath it.
  expect(faces(21, 120, 22)).toEqual({ leftTop: 42, rightTop: 45, leftBottom: 1, rightBottom: 120, leafFront: 43, leafBack: 44 });
  // The last leaf of an odd book turning: nothing left on the right, its back blank.
  expect(faces(60, 121, 61)).toEqual({ leftTop: 120, rightTop: null, leftBottom: 1, rightBottom: null, leafFront: 121, leafBack: null });
  expect(faces(61, 121)).toMatchObject({ leftTop: null, rightTop: null, leftBottom: 1 });
  expect(faces(60, 120)).toMatchObject({ leftTop: 120, rightTop: null, leftBottom: 1, rightBottom: null });
  expect(faces(30, 121)).toMatchObject({ leftTop: 60, rightTop: 61, leftBottom: 1, rightBottom: null }); // odd: a blank back
});
