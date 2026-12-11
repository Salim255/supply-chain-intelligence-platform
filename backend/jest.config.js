/** Unit tests: pure domain/engine logic and application services with fakes. */
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: 'src',
  testRegex: '.*\\.spec\\.ts$',
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/../tsconfig.json' }] },
  collectCoverageFrom: ['**/*.ts', '!**/*.module.ts', '!main.ts', '!infrastructure/database/migrations/**'],
  coverageDirectory: '../coverage',
  testEnvironment: 'node',
};
