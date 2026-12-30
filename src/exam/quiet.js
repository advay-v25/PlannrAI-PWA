/** The exam writes its own lines, so jest only says what broke. */
module.exports = class {
    onTestResult(_, result) { if (result.failureMessage) process.stdout.write(`${result.failureMessage}\n`); }
};
