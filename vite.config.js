import { defineConfig } from 'vite';

// base './' so the build works under the GitHub Pages sub-path and from disk.
export default defineConfig({
  root: 'src',
  base: './',
  build: { outDir: '../dist', emptyOutDir: true },
  test: { root: '.', include: ['tests/unit/**/*.test.js'] },
});
