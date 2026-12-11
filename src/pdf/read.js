import { readTrimBoxes } from './boxes.js';

// Open a PDF and read what the viewer needs. `pdfjs` is the pdf.js module (browser or Node build);
// `options` go to its getDocument, e.g. where its support files are.
// Page count and page sizes (`view` page 1's, `views` every page's) come from pdf.js; the TrimBoxes (one per page, or null) from our own reader,
// which may fail: then `trimBoxes` is empty. `check(doc)` may refuse the file by throwing.
// `bytes` is handed to pdf.js without a copy (print PDFs can be hundreds of MB), so it is
// unusable afterwards. The returned `doc` stays open for rendering pages; the caller closes it
// with `doc.loadingTask.destroy()` once nothing uses it (a combined file's serves book and cover, PLAN.md section 4).
async function read(pdfjs, bytes, options, check = () => {}) {
  let trimBoxes = [];
  try {
    trimBoxes = await readTrimBoxes(bytes);
  } catch (e) {
    console.warn('TrimBox not readable, using the default bleed:', e.message);
  }
  const task = pdfjs.getDocument({ ...options, data: bytes });
  try {
    const doc = await task.promise;
    check(doc);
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

// An interior PDF: one page per book page.
export const readInterior = (pdfjs, bytes, options = {}) => read(pdfjs, bytes, options);

// A cover PDF: page 1 the outside spread (back, spine, front), an optional page 2 the inside spread.
// A file with more pages is refused: a cover and interior in one file (case C) is read as an interior and split.
// `view` is page 1's; page 2's size is its own (`views[1]`, `trimBoxes[1]`), PLAN.md section 4.
export const readCover = (pdfjs, bytes, options = {}) =>
  read(pdfjs, bytes, options, (doc) => {
    if (doc.numPages > 2) throw new Error(`A cover file has one or two pages; this one has ${doc.numPages}. A file with the cover and the interior together is opened as an interior.`);
  });
