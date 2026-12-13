import { expect, it } from 'vitest';
import { defaults, forgetSettings, loadSettings, saveSettings } from '../../src/settings.js';

// A Storage stand-in.
const memory = () => {
  const items = new Map();
  const store = { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, String(v)), removeItem: (k) => items.delete(k) };
  return () => store;
};
const blocked = () => { throw new DOMException('blocked', 'SecurityError'); };

it('starts from the defaults', () => {
  expect(loadSettings(memory())).toEqual({
    grammage: 90, volume: 1.3, caliper: 117, card: 0.3, board: 2.5, square: 3, hinge: 7, wrap: 15, allowance: 0, spineOk: 0.5, spineWarn: 1,
  });
});

it('remembers what was saved', () => {
  const storage = memory();
  const mine = { grammage: 80, volume: 1.8, caliper: 144, card: 0.25, board: 3, square: 0, hinge: 6, wrap: 18, allowance: 0.5, spineOk: 0, spineWarn: 0.75 };
  saveSettings(storage, mine);
  expect(loadSettings(storage)).toEqual(mine);
  forgetSettings(storage);
  expect(loadSettings(storage)).toEqual(defaults());
});

it('keeps what another tab saved when saving a change', () => {
  const storage = memory();
  saveSettings(storage, { card: 0.5 }); // tab B
  saveSettings(storage, { caliper: 100 }); // tab A, which still shows card 0.3
  expect(loadSettings(storage)).toEqual({ ...defaults(), caliper: 100, card: 0.5 });
});

it('stores only what was changed, so the rest follows the defaults', () => {
  const storage = memory();
  saveSettings(storage, { card: 0.25 });
  expect(JSON.parse(storage().getItem('3d-book-viewer/settings'))).toEqual({ card: 0.25 });
});

it('drops values that make no sense', () => {
  const storage = memory();
  storage().setItem('3d-book-viewer/settings', JSON.stringify({ grammage: -1, volume: '1.5', caliper: null, card: 0, other: 3 }));
  expect(loadSettings(storage)).toEqual({ ...defaults(), card: 0 });
  storage().setItem('3d-book-viewer/settings', JSON.stringify({ spineOk: 2, spineWarn: 1 })); // crossed
  expect(loadSettings(storage)).toEqual(defaults());
  storage().setItem('3d-book-viewer/settings', JSON.stringify({ spineOk: 2 })); // crossed with the default warning limit
  expect(loadSettings(storage)).toEqual(defaults());
  storage().setItem('3d-book-viewer/settings', '{not json');
  expect(loadSettings(storage)).toEqual(defaults());
});

it('works without storage', () => {
  expect(loadSettings(blocked)).toEqual(defaults());
  expect(() => saveSettings(blocked, defaults())).not.toThrow();
  expect(() => forgetSettings(blocked)).not.toThrow();
});
