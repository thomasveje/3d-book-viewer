import { cpSync, createReadStream, existsSync, statSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { defineConfig } from 'vite';

// pdf.js loads support files at runtime when it renders (PLAN.md section 4): served from our own
// site under pdfjs/, copied from pdfjs-dist into the build and served from node_modules in dev.
const PDFJS = 'node_modules/pdfjs-dist';
const PDFJS_DIRS = ['wasm', 'cmaps', 'iccs', 'standard_fonts'];
const pdfjsAssets = () => ({
  name: 'pdfjs-assets',
  configureServer(server) {
    server.middlewares.use('/pdfjs', (req, res, next) => {
      const file = join(PDFJS, normalize(decodeURIComponent(req.url.split('?')[0])));
      if (!PDFJS_DIRS.some((d) => file.startsWith(join(PDFJS, d))) || !existsSync(file) || !statSync(file).isFile()) return next();
      if (file.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm');
      createReadStream(file).pipe(res);
    });
  },
  writeBundle({ dir }) {
    for (const d of PDFJS_DIRS) cpSync(join(PDFJS, d), join(dir, 'pdfjs', d), { recursive: true });
  },
});

// base './' so the build works under the GitHub Pages sub-path and from disk.
export default defineConfig({
  root: 'src',
  base: './',
  plugins: [pdfjsAssets()],
  // three.js and pdf.js are bundled on purpose (no CDN), so the main chunk is ~1 MB: warn only beyond that.
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  test: { root: '.', include: ['tests/unit/**/*.test.js'] },
});
