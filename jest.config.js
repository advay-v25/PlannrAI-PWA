const { createDefaultPreset } = require("ts-jest");

const tsJestTransformCfg = createDefaultPreset().transform;

/** @type {import("jest").Config} **/
module.exports = {
  testEnvironment: "node",
  // e2e/ and the root *.spec files belong to Playwright
  roots: ["<rootDir>/src"],
  transform: {
    ...tsJestTransformCfg,
  },
  setupFilesAfterEnv: ["<rootDir>/src/test-utils/never-asks-when.ts"],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
};