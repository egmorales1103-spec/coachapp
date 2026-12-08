import { defineConfig } from 'vitest/config';

const CI_TEST_TIMEOUT_MS = 20_000;
const LOCAL_TEST_TIMEOUT_MS = 5_000;

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: process.env.CI ? CI_TEST_TIMEOUT_MS : LOCAL_TEST_TIMEOUT_MS,
  },
});
