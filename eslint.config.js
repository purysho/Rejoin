import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist', 'node_modules', 'release-out', 'release', '**/dist/**',
      'dist-web-stage', 'Rejoin-Web.zip', 'coverage', 'test-results', 'playwright-report',
      '.agents/**', 'agent/**', 'artifacts/**', '.claude/**', '.codex/**', '.cursor/**',
    ],
  },
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['scripts/**/*.mjs', 'desktop/**/*.mjs'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
);
