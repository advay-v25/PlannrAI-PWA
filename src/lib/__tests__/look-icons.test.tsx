/** Prompt 111: the icons follow the mode, and the logo is the same one everywhere it is drawn. */
import { existsSync, readdirSync, readFileSync } from 'fs';
import path from 'path';
import { renderToString } from 'react-dom/server';
import { LogoCore } from '@/components/brand/logo-core';
import { PLAIN_LOOK, plainLogo } from '@/lib/broken-load';
import { FIRST_LOOK, PLAIN_ICONS, showIcons } from '@/lib/look-icons';

const read = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8');
const inPublic = (address: string) => existsSync(path.join(process.cwd(), 'public', address));

type Link = Record<string, string> & { parentNode?: object };
function page(saved: string | null, systemIsDark = false) {
    const links: Link[] = [], classes = new Set<string>();
    const scope = {
        document: {
            documentElement: { classList: classes },
            getElementById: (id: string) => links.find(l => l.id === id) ?? null,
            createElement: () => { const l = { setAttribute: (k: string, v: string) => { l[k] = v; }, getAttribute: (k: string) => l[k] ?? null } as unknown as Link; return l; },
            head: { appendChild: (l: Link) => { l.parentNode = {}; links.push(l); } },
        },
        window: { matchMedia: () => ({ matches: systemIsDark }) },
        localStorage: { getItem: () => saved },
    };
    Object.assign(globalThis, { document: scope.document });
    const now = () => links.map(l => [l.rel, l.href]);
    return { run: () => new Function(...Object.keys(scope), FIRST_LOOK)(...Object.values(scope)), classes, now };
}
const ICONS = (look: string) => [['icon', `/icons/tab-${look}-32.png`], ['icon', `/icons/tab-${look}.svg`], ['apple-touch-icon', `/icons/app-${look}-180.png`]];
afterEach(() => { delete (globalThis as Record<string, unknown>).document; });

it.each([['dark', false, 'dark'], ['light', true, 'light'], ['system', true, 'dark'], ['system', false, 'light'], [null, true, 'dark']] as const)(
    'saved %s, the device dark: %s, starts %s, and changes in place', (saved, system, look) => {
        const p = page(saved, system);
        p.run();
        expect([...p.classes]).toEqual([look]);
        expect(p.now()).toEqual(ICONS(look));
        const other = look === 'dark' ? 'light' : 'dark';
        showIcons(other);
        expect(p.now()).toEqual(ICONS(other));
    });

it('every icon that is named exists, and Android gets one manifest with the light tile', () => {
    const manifest = JSON.parse(read('public/manifest.json'));
    expect(manifest).toMatchObject({ id: '/', name: 'PlannrAI' });
    expect(manifest.icons.map((i: { purpose: string }) => i.purpose)).toEqual(['any', 'any', 'maskable', 'maskable', 'monochrome']);
    const named = [...ICONS('light'), ...ICONS('dark')].map(i => i[1]).concat(manifest.icons.map((i: { src: string }) => i.src));
    for (const text of [PLAIN_ICONS, read('public/sw.js'), read('src/hooks/use-notifications.ts')]) named.push(...(text.match(/\/icons\/[\w.-]+/g) ?? []));
    expect(named.filter(i => !inPublic(i))).toEqual([]);
    expect(inPublic('/favicon.ico')).toBe(true);
});

it('the logo is the same drawing with the same colours, also where the styles are missing', () => {
    const shapes = (svg: string) => [...svg.matchAll(/<rect[^>]*>/g)].map(([r]) => ['x', 'y', 'width', 'height', 'rx'].map(k => Number(r.match(new RegExp(` ${k}="([\\d.]+)"`))?.[1] ?? 0)));
    const kit = shapes(read('public/icons/tab-light.svg'));
    expect(kit).toHaveLength(4);
    for (const kind of ['plain', 'ball', 'both'] as const) expect(shapes(renderToString(LogoCore({ kind })))).toEqual(kit);
    expect(shapes(plainLogo('80px'))).toEqual(kit);
    expect(shapes(read('public/offline.html'))).toEqual(kit);
    const css = read('src/app/globals.css'), offline = read('public/offline.html');
    for (const look of ['light', 'dark'] as const) {
        const [main, block] = [...read(`public/icons/tab-${look}.svg`).matchAll(/fill="(#\w{6})"/g)].map(m => m[1]);
        expect(css).toContain(`--mark: ${main}; --mark-block: ${block};`);
        expect(offline).toContain(`--mark: ${main}; --mark-block: ${block};`);
        expect(PLAIN_LOOK[look]).toContain(`--mark:${main};--mark-block:${block};`);
    }
});

it('the mode and the watch over missing files are one script, or a failure falls in between', () => {
    expect(read('src/app/layout.tsx')).toContain('__html: `${FIRST_LOOK};${EARLY}`');
});

it('nothing draws the old star any more', () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(f => (f.name === '__tests__' ? [] : f.isDirectory() ? files(path.join(dir, f.name)) : [path.join(dir, f.name)]));
    const old = [...files('src'), ...files('public')].filter(f => /\.(tsx?|css|html|js|json|svg)$/.test(f)).filter(f => /M9\.937|\/logo\.png|icons\/icon/.test(read(f)));
    expect(old).toEqual([]);
});
