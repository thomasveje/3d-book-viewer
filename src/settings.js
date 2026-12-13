// Settings that belong to the user or their printer, not to a file, remembered in this browser (PLAN.md
// section 2): paper, card, a hardcover's case and the printer's spine tolerance. Storage may be missing, blocked or full; then
// the viewer just starts from the defaults and forgets, never fails. `storage` is a function returning it,
// since merely reading `localStorage` throws where it is blocked.
import { caliper, DEFAULTS } from './book.js';

const KEY = '3d-book-viewer/settings';

export const defaults = () => ({
  grammage: DEFAULTS.grammage, volume: DEFAULTS.volume, caliper: caliper(DEFAULTS.grammage, DEFAULTS.volume), card: DEFAULTS.card,
  board: DEFAULTS.board, square: DEFAULTS.square, hinge: DEFAULTS.hinge, wrap: DEFAULTS.wrap, allowance: DEFAULTS.allowance,
  spineOk: DEFAULTS.spineOk, spineWarn: DEFAULTS.spineWarn,
});
const ZERO_OK = ['card', 'board', 'square', 'hinge', 'wrap', 'allowance', 'spineOk', 'spineWarn']; // may be 0; the rest must be more

// What is remembered; a value that isn't a positive number (or zero, for ZERO_OK) is dropped.
function stored(storage) {
  const settings = {};
  try {
    const saved = JSON.parse(storage().getItem(KEY)) ?? {};
    for (const k of Object.keys(defaults())) {
      const v = saved[k];
      if (typeof v === 'number' && (v > 0 || (ZERO_OK.includes(k) && v === 0))) settings[k] = v;
    }
  } catch {
    // none remembered, or no storage
  }
  return settings;
}

// A warning limit below the OK one is no tolerance: both back to the defaults, also when only one was stored.
export function loadSettings(storage) {
  const s = { ...defaults(), ...stored(storage) };
  return s.spineWarn < s.spineOk ? { ...s, spineOk: DEFAULTS.spineOk, spineWarn: DEFAULTS.spineWarn } : s;
}

// The changes over what is stored: a change in one tab keeps what another tab saved, and what was never
// changed stays out, so it follows the defaults.
export function saveSettings(storage, changes) {
  try {
    storage().setItem(KEY, JSON.stringify({ ...stored(storage), ...changes }));
  } catch {
    // no storage: forgotten at the next visit
  }
}

export function forgetSettings(storage) {
  try {
    storage().removeItem(KEY);
  } catch {
    // nothing to forget
  }
}
