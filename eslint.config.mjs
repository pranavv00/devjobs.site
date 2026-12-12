import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    '.next/**',
    '.open-next/**',
    '.wrangler/**',
    'src/generated/**',
    'astro-app/**',
    'scratch/**',
    'test-results/**',
    'playwright-report/**',
    'next-env.d.ts',
  ]),
]);
