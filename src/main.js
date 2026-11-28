// Entry point. The viewer is built up milestone by milestone (docs/PLAN.md section 10).
import * as pdfjs from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { readInterior } from './pdf/read.js';
import { blockThickness, caliper, DEFAULTS, detectBleed, sheets, trimSize } from './book.js';

pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

const $ = (id) => document.getElementById(id);
const fmt = (v, digits = 1) => v.toLocaleString('en', { maximumFractionDigits: digits });
let book = null; // { pages, view, bleed }
let loading = 0; // only the most recent load may update the page
let cal = caliper(DEFAULTS.grammage, DEFAULTS.volume); // last valid caliper, µm; inputs may be empty while retyping

$('in-grammage').value = DEFAULTS.grammage;
$('in-volume').value = DEFAULTS.volume;
$('in-caliper').value = cal;

async function load(file) {
  const me = ++loading;
  $('status').textContent = `Reading ${file.name}…`;
  try {
    const info = await readInterior(pdfjs, new Uint8Array(await file.arrayBuffer()));
    if (me !== loading) return;
    book = { ...info, bleed: detectBleed(info.view, info.trimBox) };
    const { left, right, top, bottom } = book.bleed;
    $('in-bleed').value = left === right && left === top && left === bottom ? left : '';
    $('name').textContent = file.name;
    $('status').textContent = '';
    $('result').hidden = false;
    show();
  } catch (e) {
    if (me !== loading) return;
    $('result').hidden = true;
    $('status').textContent = `Could not read ${file.name}: ${e.message}`;
  }
}

function show() {
  const { pages, view, bleed } = book;
  const trim = trimSize(view, bleed);
  const edges = [bleed.left, bleed.right, bleed.top, bleed.bottom];
  const amount = edges.every((e) => e === edges[0])
    ? `${fmt(edges[0], 2)} mm`
    : `left ${fmt(bleed.left, 2)}, right ${fmt(bleed.right, 2)}, top ${fmt(bleed.top, 2)}, bottom ${fmt(bleed.bottom, 2)} mm`;
  const source = bleed.edited ? 'entered' : bleed.detected ? 'from the TrimBox' : 'default, no TrimBox found';
  $('pages').textContent = pages % 2 ? `${pages} (odd: the last leaf has a blank back)` : pages;
  $('trim').textContent = `${fmt(trim.width)} × ${fmt(trim.height)} mm`;
  $('bleed').textContent = `${amount} (${source})`;
  $('sheets').textContent = sheets(pages);
  $('block').textContent = `${fmt(blockThickness(pages, cal), 2)} mm (${fmt(cal)} µm per sheet)`;
}

$('in-bleed').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  if (!book || e.target.value === '' || v < 0) return;
  const bleed = { left: v, right: v, top: v, bottom: v, edited: true };
  const trim = trimSize(book.view, bleed);
  if (trim.width <= 0 || trim.height <= 0) return; // more bleed than page
  book.bleed = bleed;
  show();
});
for (const id of ['in-grammage', 'in-volume']) {
  $(id).addEventListener('input', () => {
    const c = caliper(Number($('in-grammage').value), Number($('in-volume').value));
    if (!(c > 0)) return; // empty or zero while retyping
    cal = $('in-caliper').value = Math.round(c * 10) / 10;
    if (book) show();
  });
}
$('in-caliper').addEventListener('input', (e) => {
  if (!(Number(e.target.value) > 0)) return;
  cal = Number(e.target.value);
  if (book) show();
});

$('file').addEventListener('change', (e) => {
  const file = e.target.files[0];
  e.target.value = ''; // browsers fire no change for the file already picked, e.g. a re-exported book.pdf
  if (file) load(file);
});
const drop = $('drop');
drop.addEventListener('dragover', () => drop.classList.add('over'));
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
// The whole page takes the drop, so a near miss doesn't make the browser open the PDF itself.
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  if (e.dataTransfer.files[0]) load(e.dataTransfer.files[0]);
});
