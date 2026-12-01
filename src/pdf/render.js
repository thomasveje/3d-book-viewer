// Render PDF pages to canvases cropped to the trim, for textures (PLAN.md section 4).
import { PT, trimSize } from '../book.js';

export const PAGE_PX = 1400; // texture height of the trim, "normal" quality

// pdf.js viewport parameters that crop a page to its trim at `px` pixels trim height.
// `view` is the page box in points, `bleed` per edge in mm. Returns the scale, the offsets
// that move the trim's top-left corner to the canvas origin, and the canvas size.
export function trimViewport(view, bleed, px = PAGE_PX) {
  const trim = trimSize(view, bleed);
  const pxPerMm = px / trim.height;
  return {
    scale: pxPerMm * PT, // canvas px per point
    offsetX: -bleed.left * pxPerMm,
    offsetY: -bleed.top * pxPerMm,
    width: Math.round(trim.width * pxPerMm),
    height: px,
  };
}

// Page `n` (1-based) of an open pdf.js document, as printed (print intent), cropped to the trim.
// Aborting `signal` cancels the render, which then rejects.
export async function renderPage(doc, n, bleed, signal) {
  const page = await doc.getPage(n);
  signal.throwIfAborted();
  const { scale, offsetX, offsetY, width, height } = trimViewport(page.view, bleed);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  // Our context, not pdf.js's opaque one (a canvas keeps its first): on an opaque canvas a browser may draw text
  // with sub-pixel (coloured) anti-aliasing, which turns into colour fringes once the page is a texture.
  // If the browser gives none, the page fails here: pdf.js asking again would not say why.
  try {
    if (!canvas.getContext('2d', { willReadFrequently: true })) throw new Error('no 2D canvas'); // as pdf.js asks, without enableHWA
    const task = page.render({ canvas, viewport: page.getViewport({ scale, offsetX, offsetY }), intent: 'print' });
    signal.addEventListener('abort', () => task.cancel(), { once: true });
    await task.promise;
  } finally {
    page.cleanup();
  }
  return canvas;
}
