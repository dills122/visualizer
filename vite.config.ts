import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  build: {
    target: 'es2023',
    chunkSizeWarningLimit: 1200, // three.js, all of which is needed before the first frame
  },
  test: { testTimeout: 20_000 }, // long pieces of music, on machines that may be busy
});
