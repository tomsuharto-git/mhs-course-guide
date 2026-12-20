import path from 'node:path';
import { defineConfig } from 'vitest/config';

// Runs only the database access tests against the local Supabase stack.
export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  test: {
    environment: 'node',
    include: ['src/lib/supabase/**/*.test.ts'],
    testTimeout: 30000,
    hookTimeout: 60000,
  },
});
