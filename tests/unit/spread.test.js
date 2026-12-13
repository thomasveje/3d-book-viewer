import { describe, expect, it } from 'vitest';
import { coverPlace, faces, itemFaces, items, leafPages, pagesNear, sheets, spread, spreadLabel } from '../../src/book.js';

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

describe('with a cover', () => {
  it.each([
    [120, 0, null, 'front', 'Front cover'],
    [120, 1, 'insideFront', 1, 'Inside front cover · p. 1'],
    [120, 22, 42, 43, 'pp. 42–43'],
    [120, 61, 120, 'insideBack', 'p. 120 · Inside back cover'],
    [120, 62, 'back', null, 'Back cover'],
    [121, 62, null, 'insideBack', 'Inside back cover'], // the blank back of the last leaf faces it
  ])('shows the faces of %i pages with %i items turned', (pages, k, left, right, label) => {
    expect(spread(k, pages, true)).toEqual({ left, right });
    expect(spreadLabel(k, pages, true)).toBe(label);
  });

  it('counts the covers as items', () => {
    expect(items(120, true)).toBe(62);
    expect(itemFaces(0, 120, true)).toEqual({ front: 'front', back: 'insideFront' });
    expect(itemFaces(1, 120, true)).toEqual({ front: 1, back: 2 });
    expect(itemFaces(61, 120, true)).toEqual({ front: 'insideBack', back: 'back' });
  });

  it('puts the covers on the outer faces of the book', () => {
    expect(faces(0, 120, 0, true)).toEqual({ leftTop: null, rightTop: 'front', leftBottom: null, rightBottom: 'back', leafFront: null, leafBack: null });
    expect(faces(0, 120, 1, true)).toEqual({ leftTop: null, rightTop: 1, leftBottom: null, rightBottom: 'back', leafFront: 'front', leafBack: 'insideFront' });
    expect(faces(22, 120, 22, true)).toMatchObject({ leftTop: 42, rightTop: 43, leftBottom: 'front', rightBottom: 'back' });
    expect(faces(61, 120, 62, true)).toMatchObject({ leftTop: 120, rightTop: null, leafFront: 'insideBack', leafBack: 'back' });
  });

  it('renders pages only, not the covers', () => {
    expect(pagesNear(0, 120, true)).toEqual([1, 2]); // the front cover turns first, then leaf 1
    expect(pagesNear(22, 120, true)).toEqual(pagesNear(21, 120));
  });

  it('keeps the reader in place when a cover is added or removed', () => {
    for (const [without, withCover] of [[0, 0], [1, 2], [21, 22], [60, 62]]) {
      expect(coverPlace(without, 120, false, true)).toBe(withCover);
      expect(coverPlace(withCover, 120, true, false)).toBe(without);
      expect(spreadLabel(coverPlace(without, 120, false, true), 120, true)).toBe(without % 60 ? spreadLabel(without, 120) : without ? 'Back cover' : 'Front cover');
    }
    expect(coverPlace(1, 120, true, false)).toBe(0); // inside front cover · p. 1 → closed on p. 1
    expect(coverPlace(61, 120, true, false)).toBe(60); // p. 120 · inside back cover → closed on p. 120
  });

  describe('hardcover', () => {
    const hc = 'hardcover';
    it('puts a flyleaf between each board and the block', () => {
      expect(items(120, hc)).toBe(64);
      expect(itemFaces(0, 120, hc)).toEqual({ front: 'front', back: 'insideFront' });
      expect(itemFaces(1, 120, hc)).toEqual({ front: 'flyleaf', back: 'flyleaf' });
      expect(itemFaces(2, 120, hc)).toEqual({ front: 1, back: 2 });
      expect(itemFaces(62, 120, hc)).toEqual({ front: 'flyleaf', back: 'flyleaf' });
      expect(itemFaces(63, 120, hc)).toEqual({ front: 'insideBack', back: 'back' });
    });
    it('names the endpapers in the spread', () => {
      expect(spreadLabel(0, 120, hc)).toBe('Front cover');
      expect(spreadLabel(1, 120, hc)).toBe('Inside front cover · Endpaper');
      expect(spreadLabel(2, 120, hc)).toBe('Endpaper · p. 1');
      expect(spreadLabel(3, 120, hc)).toBe('pp. 2–3');
      expect(spreadLabel(62, 120, hc)).toBe('p. 120 · Endpaper');
      expect(spreadLabel(63, 120, hc)).toBe('Endpaper · Inside back cover');
      expect(spreadLabel(64, 120, hc)).toBe('Back cover');
    });
    it('renders pages only, not the endpapers', () => {
      expect(pagesNear(1, 120, hc)).toEqual([1, 2]);
      expect(pagesNear(3, 120, hc)).toEqual(pagesNear(1, 120)); // pp. 2–3 either way
    });
    it('keeps the reader in place across bindings', () => {
      expect(coverPlace(0, 120, false, hc)).toBe(0);
      expect(coverPlace(60, 120, false, hc)).toBe(64); // closed back up stays so
      expect(coverPlace(21, 120, false, hc)).toBe(23);
      expect(coverPlace(23, 120, hc, true)).toBe(22); // the same leaves turned as a paperback
      expect(coverPlace(22, 120, true, hc)).toBe(23);
      expect(coverPlace(1, 120, hc, true)).toBe(1); // on the inside front cover: there too
      expect(coverPlace(2, 120, hc, false)).toBe(0); // flyleaf turned, the cover removed: closed on p. 1
      expect(coverPlace(63, 120, hc, true)).toBe(61); // at the back flyleaf: p. 120 · inside back cover
    });
  });
});
