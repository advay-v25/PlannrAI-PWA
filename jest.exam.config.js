// `npm run coach-exam` only: it asks the real AI services. `npm test` never runs it.
module.exports = { ...require('./jest.config'), testMatch: ['<rootDir>/src/exam/*.exam.ts'] };
