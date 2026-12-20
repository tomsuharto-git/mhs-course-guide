import path from 'node:path';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  test: {
    environment: 'node',
    // Database access tests need the local Supabase stack: run them with `npm run test:db`.
    exclude: [...configDefaults.exclude, 'src/lib/supabase/**'],
  },
});
