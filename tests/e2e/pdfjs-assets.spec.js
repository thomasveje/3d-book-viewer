import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

// pdf.js fetches these while rendering (PLAN.md section 4); they must come from our own site.
test('serves the pdf.js support files from the site itself', async ({ request }) => {
  for (const file of ['wasm/openjpeg.wasm', 'cmaps/78-H.bcmap', 'iccs/CGATS001Compat-v2-micro.icc', 'standard_fonts/FoxitSerif.pfb']) {
    const res = await request.get(`pdfjs/${file}`);
    expect(res.ok(), file).toBe(true);
    // The same bytes as in pdfjs-dist, not the page the server falls back to for unknown paths.
    expect((await res.body()).equals(readFileSync(`node_modules/pdfjs-dist/${file}`)), file).toBe(true);
  }
});
