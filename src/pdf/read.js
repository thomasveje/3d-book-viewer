import { readTrimBoxes } from './boxes.js';

// Open an interior PDF and read what the viewer needs. `pdfjs` is the pdf.js module (browser or Node build);
// `options` go to its getDocument, e.g. where its support files are.
// Page count and page size come from pdf.js; the TrimBox from our own reader, which may fail.
// `bytes` is handed to pdf.js without a copy (print PDFs can be hundreds of MB), so it is
// unusable afterwards. The returned `doc` stays open for rendering pages; the caller closes it
// with `doc.loadingTask.destroy()` when another file replaces it (PLAN.md section 4).
export async function readInterior(pdfjs, bytes, options = {}) {
  let trimBox = null;
  try {
    trimBox = (await readTrimBoxes(bytes))[0];
  } catch (e) {
    console.warn('TrimBox not readable, using the default bleed:', e.message);
  }
  const task = pdfjs.getDocument({ ...options, data: bytes });
  try {
    const doc = await task.promise;
    // Rotated pages are not supported (PLAN.md section 4); pdf.js resolves inherited /Rotate.
    for (let i = 1; i <= doc.numPages; i++) {
      if ((await doc.getPage(i)).rotate) throw new Error(`Page ${i} is rotated (/Rotate); rotated pages are not supported.`);
    }
    const page = await doc.getPage(1);
    return { doc, pages: doc.numPages, view: page.view, trimBox };
  } catch (e) {
    task.destroy();
    throw e;
  }
}
