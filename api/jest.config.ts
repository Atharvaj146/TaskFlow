import type { Config } from 'jest';

const config: Config = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['**/__tests__/**/*.test.ts'],
  setupFiles: ['<rootDir>/src/__tests__/setup/env.ts'],
  testTimeout: 30000,
  verbose: true,
  forceExit: true,
};

export default config;
