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
    // One file at a time: the files share one database, and some checks (a global family
    // count, the backup listing then downloading every photo) race with other files' writes.
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 60000,
  },
});
