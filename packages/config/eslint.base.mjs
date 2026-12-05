// Configuration ESLint partagée (flat config). Règles strictes sur l'argent et la sécurité.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/.next/**', '**/coverage/**', '**/node_modules/**', '**/generated/**', '**/*.d.ts'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'smart'],
      // Interdit parseFloat sur les montants : utiliser @yianen/domain (decimal.js)
      'no-restricted-globals': ['error', { name: 'parseFloat', message: 'Montants : utiliser dec() de @yianen/domain' }],
    },
  },
  {
    files: ['**/*.test.ts', '**/*.spec.ts', '**/test/**', '**/scripts/**', '**/seeds/**'],
    rules: { 'no-console': 'off' },
  },
);
