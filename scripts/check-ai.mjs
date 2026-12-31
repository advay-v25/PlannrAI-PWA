// `npm run check-ai`: which AI services work right now? With `-- --short` only the short question, one call for each model.
// Reads the keys from .env.local and never shows them.
import { readFileSync } from 'node:fs';
import { checkAI } from '../src/lib/ai/check.mjs';

const root = new URL('../', import.meta.url);
const env = { ...process.env };
try {
    for (const line of readFileSync(new URL('.env.local', root), 'utf8').split(/\r?\n/)) {
        const found = line.match(/^\s*(?:export\s+)?([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/);
        if (found) env[found[1]] = found[2].replace(/^(["'])(.*)\1$/, '$2');
    }
} catch {
    console.log('There is no .env.local here, so there are no keys to try.');
}

const list = JSON.parse(readFileSync(new URL('src/lib/ai/models.json', root), 'utf8'));
const short = process.argv.includes('--short');
console.log(`Asking every service. This takes up to a minute and uses ${short ? 'one call' : 'two calls'} of each model.\n`);
const rows = await checkAI(list, env, { realSize: !short });

const table = [['Service', 'Model', 'Works', 'Short question', 'Real size', 'Why not'], ...rows.map(r => [
    r.service + (rows.some(o => o.service === r.service && o.key !== r.key) ? ` (${r.key})` : ''), r.model,
    r.works ? 'yes' : 'NO', r.ms ? `${(r.ms / 1000).toFixed(1)} s` : '-',
    r.real ? (r.real.works ? `${(r.real.ms / 1000).toFixed(1)} s` : 'NO') : '-',
    r.why || r.real?.why || '',
])];
const widths = table[0].map((_, i) => Math.max(...table.map(row => row[i].length)));
for (const row of table) console.log(row.map((cell, i) => cell.padEnd(widths[i])).join('  ').trimEnd());

const working = new Set(rows.filter(r => r.works).map(r => r.service));
console.log(working.size
    ? `\n${working.size} of ${Object.keys(list.services).length} services work, so the coach can answer.`
    : '\nNo service works, so the coach cannot think. "Why not" says what is wrong with each key.');
