module.exports = {
  testEnvironment: 'jsdom',
  testTimeout: 30000, // axe + jsdom sous charge (turbo en parallèle)
  roots: ['<rootDir>/test'],
  setupFilesAfterEnv: ['<rootDir>/test/setup.ts'],
  transform: { '^.+\\.tsx?$': ['ts-jest', { tsconfig: { jsx: 'react-jsx', esModuleInterop: true, module: 'commonjs', target: 'ES2022', isolatedModules: true } }] },
};
