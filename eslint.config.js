import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import prettier from 'eslint-config-prettier/flat';
import { configs as reactA11y } from 'eslint-plugin-react-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import ts from 'typescript-eslint';

export default defineConfig(
  globalIgnores(['dist/', 'coverage/', 'src-tauri/', 'target/']),
  js.configs.recommended,
  ts.configs.recommended,
  {
    files: ['{src,tests,browser-preview}/**/*.{js,jsx,ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['**/*.{jsx,tsx}'],
    extends: [reactA11y.recommended],
    // The associated-label rule recognizes button text supplied by a JSX expression.
    rules: { 'react-a11y/no-missing-aria-labels': 'off' },
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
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
