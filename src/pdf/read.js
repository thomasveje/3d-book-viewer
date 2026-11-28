import { readTrimBoxes } from './boxes.js';

// Read what M1 needs from an interior PDF. `pdfjs` is the pdf.js module (browser or Node build).
// Page count and page size come from pdf.js; the TrimBox from our own reader, which may fail.
// `bytes` is handed to pdf.js without a copy (print PDFs can be hundreds of MB), so it is
// unusable afterwards.
export async function readInterior(pdfjs, bytes) {
  let trimBox = null;
  try {
    trimBox = (await readTrimBoxes(bytes))[0];
  } catch (e) {
    console.warn('TrimBox not readable, using the default bleed:', e.message);
  }
  const task = pdfjs.getDocument({ data: bytes });
  try {
    const doc = await task.promise;
    // Rotated pages are not supported (PLAN.md section 4); pdf.js resolves inherited /Rotate.
    for (let i = 1; i <= doc.numPages; i++) {
      if ((await doc.getPage(i)).rotate) throw new Error(`Page ${i} is rotated (/Rotate); rotated pages are not supported.`);
    }
    const page = await doc.getPage(1);
    return { pages: doc.numPages, view: page.view, trimBox };
  } finally {
    task.destroy();
  }
}
