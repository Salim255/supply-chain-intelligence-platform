// @ts-check
import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', 'eslint.config.mjs', 'jest.config.js', 'test/jest-e2e.config.js'] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  {
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-floating-promises': 'error',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
  {
    // The engine is pure domain logic: no framework, ORM or application-module imports.
    files: ['src/engine/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['@nestjs/*', 'typeorm', 'pg', '@angular/*', 'express'], message: 'The engine must stay framework-independent.' },
            { group: ['**/modules/**', '**/infrastructure/**', '**/common/**'], message: 'The engine must not depend on application code.' },
          ],
        },
      ],
    },
  },
  {
    files: ['src/infrastructure/database/seeds/**/*.ts', 'src/main.ts'],
    rules: { 'no-console': 'off' },
  },
);
