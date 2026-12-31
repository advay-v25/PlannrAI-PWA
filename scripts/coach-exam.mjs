/**
 * `npm run coach-exam`: messages of an invented student to the real coach route, with the real AI and a made-up calendar.
 *
 *   npm run coach-exam                      what was not asked yet
 *   npm run coach-exam -- --only=move       one kind, one id, "singles" or "talks" ("does-it", "just-talk": Prompt 109)
 *   npm run coach-exam -- --without=gemini  as if that service were off
 *   npm run coach-exam -- --again           also what was asked before (or --again=wrong)
 *   npm run coach-exam -- --wait=10         seconds between two calls of the AI (6)
 *   npm run coach-exam -- --show            asks nothing, shows the answers of last time
 *   npm run coach-exam -- --why             also which services were asked, and why one was skipped
 *   npm run coach-exam -- --model=geminiLite   only that model of models.json, to compare them
 *   npm run coach-exam -- --most=250        no more real calls than this in a day (--each=90 for one model)
 *
 * A real answer is kept in node_modules/.cache/coach-exam and used again for exactly the same request, so a second run costs nothing.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const options = Object.fromEntries(process.argv.slice(2).filter(a => a.startsWith('--')).map(a => {
    const [name, value = 'yes'] = a.slice(2).split('=');
    return [`COACH_EXAM_${name.toUpperCase()}`, value];
}));
const { status } = spawnSync('npx', ['jest', '--config', 'jest.exam.config.js', '--silent=false', '--reporters=<rootDir>/src/exam/quiet.js'], {
    cwd: fileURLToPath(new URL('../', import.meta.url)), stdio: 'inherit', env: { ...process.env, ...options, COACH_EXAM: 'yes' },
});
process.exit(status ?? 1);
