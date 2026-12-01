import { expect, it, vi } from 'vitest';
import { pagesNear } from '../../src/book.js';
import { pageCache } from '../../src/pages.js';

it('wants the spread in view first, then the leaves that turn next', () => {
  expect(pagesNear(0, 120)).toEqual([1, 2, 3, 4]); // closed: only forward
  expect(pagesNear(21, 120)).toEqual([42, 43, 44, 41, 45, 46, 39, 40]);
  expect(pagesNear(60, 120)).toEqual([120, 119, 117, 118]); // closed back up: only backward
  expect(pagesNear(61, 121)).toEqual([121, 119, 120]); // the blank back of leaf 60 is left out
});

// A render that finishes when the test says so, for page n.
function fakes(size = 3) {
  const runs = new Map(); // n → { resolve, reject, signal }
  const render = vi.fn((n, signal) => new Promise((resolve, reject) => {
    runs.set(n, { resolve, reject, signal });
    signal.addEventListener('abort', () => reject(new Error('cancelled')));
  }));
  const dispose = vi.fn();
  const ready = vi.fn();
  const failed = vi.fn();
  const cache = pageCache({ render, dispose, ready, failed, size });
  const finish = async (n) => {
    runs.get(n).resolve(`page ${n}`);
    await vi.waitFor(() => expect(cache.get(n)).toBe(`page ${n}`));
  };
  return { cache, render, dispose, ready, failed, runs, finish };
}

it('renders one page at a time, in the order wanted', async () => {
  const f = fakes();
  f.cache.want([5, 4]);
  expect(f.render).toHaveBeenCalledTimes(1);
  await f.finish(5);
  expect(f.ready).toHaveBeenCalledWith(5);
  await f.finish(4);
  expect(f.render.mock.calls.map((c) => c[0])).toEqual([5, 4]);
  expect(f.cache.pending()).toEqual([]);
});

it('cancels a render no longer wanted and keeps at most `size` pages, dropping the least recently used', async () => {
  const f = fakes(2);
  f.cache.want([1]);
  f.cache.want([2]); // page 1 no longer wanted
  expect(f.runs.get(1).signal.aborted).toBe(true);
  await vi.waitFor(() => expect(f.render).toHaveBeenCalledTimes(2));
  await f.finish(2);
  f.cache.want([3]);
  await f.finish(3);
  f.cache.want([2, 4]); // 2 is used again, so 3 is now the oldest
  await f.finish(4);
  expect(f.dispose).toHaveBeenCalledWith('page 3');
  expect(f.cache.get(3)).toBeUndefined();
  expect(f.cache.get(2)).toBe('page 2');
  expect(f.failed).not.toHaveBeenCalled(); // a cancelled render is not a failure
});

it('reports a failed page once and does not retry it until cleared', async () => {
  const f = fakes();
  f.cache.want([7, 8]);
  f.runs.get(7).reject(new Error('broken'));
  await vi.waitFor(() => expect(f.failed).toHaveBeenCalledWith(7, expect.any(Error)));
  await f.finish(8);
  f.cache.want([7, 8]);
  expect(f.render).toHaveBeenCalledTimes(2);
  expect(f.cache.pending()).toEqual([]);
});

it('disposes everything on clear, including a render that finishes after it', async () => {
  const f = fakes();
  f.cache.want([1]);
  await f.finish(1);
  f.render.mockImplementationOnce((n) => new Promise((resolve) => f.runs.set(n, { resolve }))); // ignores cancelling
  f.cache.want([1, 2]);
  f.cache.clear();
  expect(f.dispose).toHaveBeenCalledWith('page 1');
  expect(f.cache.get(1)).toBeUndefined();
  f.runs.get(2).resolve('page 2');
  await vi.waitFor(() => expect(f.dispose).toHaveBeenCalledWith('page 2'));
  expect(f.cache.get(2)).toBeUndefined();
  f.cache.want([1]);
  await f.finish(1); // rendered afresh after the clear
  expect(f.render).toHaveBeenCalledTimes(3);
});

it('never evicts a page that is wanted, even past `size`', async () => {
  const f = fakes(1);
  f.cache.want([1, 2]);
  await f.finish(1);
  await f.finish(2);
  expect(f.dispose).not.toHaveBeenCalled();
  expect(f.cache.get(1)).toBe('page 1');
});
