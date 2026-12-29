// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/citewell/',
  plugins: [react()],
  server: { port: 4142, strictPort: true },
  preview: { port: 4140, strictPort: true },
  test: { environment: 'node', include: ['tests/**/*.test.ts'], testTimeout: 30_000 },
});
