import { readTrimBoxes } from './boxes.js';

// Open a PDF and read what the viewer needs. `pdfjs` is the pdf.js module (browser or Node build);
// `options` go to its getDocument, e.g. where its support files are.
// Page count and page sizes (`view` page 1's, `views` every page's) come from pdf.js; the TrimBoxes (one per page, or null) from our own reader,
// which may fail: then `trimBoxes` is empty.
// `bytes` is handed to pdf.js without a copy (print PDFs can be hundreds of MB), so it is
// unusable afterwards. The returned `doc` stays open for rendering pages; the caller closes it
// with `doc.loadingTask.destroy()` once nothing uses it (a combined file's serves book and cover, PLAN.md section 4).
async function read(pdfjs, bytes, options) {
  let trimBoxes = [];
  try {
    trimBoxes = await readTrimBoxes(bytes);
  } catch (e) {
    console.warn('TrimBox not readable, using the default bleed:', e.message);
  }
  const task = pdfjs.getDocument({ ...options, data: bytes });
  try {
    const doc = await task.promise;
    // Rotated pages are not supported (PLAN.md section 4); pdf.js resolves inherited /Rotate. Every page is
    // opened for that anyway, so its size is kept too: files are classified by page size (classify.js).
    const views = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      if (page.rotate) throw new Error(`Page ${i} is rotated (/Rotate); rotated pages are not supported.`);
      views.push(page.view);
    }
    if (!views.length) throw new Error('The PDF has no pages.');
    return { doc, pages: doc.numPages, view: views[0], views, trimBoxes };
  } catch (e) {
    task.destroy();
    throw e;
  }
}

// Any PDF given: an interior, a cover or both in one file; classify.js says which.
export const readInterior = (pdfjs, bytes, options = {}) => read(pdfjs, bytes, options);

