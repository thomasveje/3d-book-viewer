import { defineConfig } from 'vite';

// base './' so the build works under the GitHub Pages sub-path and from disk.
export default defineConfig({
  root: 'src',
  base: './',
  // three.js and pdf.js are bundled on purpose (no CDN), so the main chunk is ~1 MB: warn only beyond that.
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  test: { root: '.', include: ['tests/unit/**/*.test.js'] },
});
