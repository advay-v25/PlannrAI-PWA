import fs from 'fs';

/** Prompt 91 §3: these had only the colour for dark mode, too light to read on a light page. */
const FILES = ['src/app/app/page.tsx', 'src/components/goals/load-card.tsx', 'src/components/goals/goal-view.tsx'];

it.each(FILES)('%s: no light text colour without one for light mode', file => {
    const source = fs.readFileSync(file, 'utf8');
    // Icons and emoji are not read
    const texts = source.split('\n').filter(line => /<(h\d|p|button)\b|\? '|className="[^"]*font-bold/.test(line) && !/<(span className="[^"]*text-xl|[A-Z]\w+ (size|className))/.test(line));
    const bare = texts.filter(line => /(?<![\w:-])text-(orange|emerald|green|red|amber|purple)-(100|300|400|500)\b/.test(line) || /(?<![\w:-])text-white\/90/.test(line));
    expect(bare.map(line => line.trim())).toEqual([]);
});
