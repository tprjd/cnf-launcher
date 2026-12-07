import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import prettier from 'eslint-config-prettier/flat';
import globals from 'globals';
import ts from 'typescript-eslint';

export default defineConfig(
  globalIgnores(['dist/', 'coverage/', 'src-tauri/', 'target/']),
  js.configs.recommended,
  ts.configs.recommended,
  {
    files: ['{src,tests}/**/*.{js,ts}'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['*.{js,mjs,ts}', 'tools/**/*.{js,mjs,ts}'],
    languageOptions: { globals: globals.node },
  },
  prettier,
  {
    rules: {
      curly: ['error', 'all'],
      'one-var': ['error', 'never'],
    },
  },
);
