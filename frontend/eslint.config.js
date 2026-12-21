import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';
import { defineConfig, globalIgnores } from 'eslint/config';

export default defineConfig([
  // playground/ is scratch space for lesson exercises
  globalIgnores(['dist', 'playground', 'playwright-report', 'test-results']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: ['playwright.config.ts', 'e2e/**/*.ts'],
    languageOptions: {
      // Allow Node globals like process.env and Buffer inside Playwright test files
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      // Playwright fixtures take a callback named `use`, which ESLint mistakes for a React hook
      'react-hooks/rules-of-hooks': 'off',
    },
  },
]);
