const baseConfig = require('./jest.config');

module.exports = {
  ...baseConfig,
  displayName: 'integration',
  testEnvironment: '<rootDir>/jest.integration.environment.js',
  setupFilesAfterEnv: ['<rootDir>/jest.integration.setup.js'],
  testPathIgnorePatterns: ['/node_modules/'],
  testMatch: ['<rootDir>/__tests__/integration/**/*.test.[jt]s?(x)'],
  testTimeout: 20000,
};
