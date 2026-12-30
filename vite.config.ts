import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  build: {
    target: 'es2023',
    chunkSizeWarningLimit: 1000, // the shared Three.js WebGPU and WebGL engine is about 944 kB
    rolldownOptions: {
      output: {
        // Keep the engine cacheable across changes to individual scenes.
        codeSplitting: { groups: [{ name: 'three', test: /node_modules[\\/]three[\\/](build|examples)[\\/]/ }] },
      },
    },
  },
  test: { testTimeout: 20_000 }, // long pieces of music, on machines that may be busy
});
