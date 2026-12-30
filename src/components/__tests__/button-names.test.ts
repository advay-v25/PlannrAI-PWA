import fs from 'fs';
import path from 'path';
import ts from 'typescript';

/** Reads the source: a button that shows only an icon must say what it is to a screen reader. */
const ROOT = path.join(process.cwd(), 'src');
const BUTTONS = /^(button|motion\.button|GlassButton|Button)$/;

const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : files(full);
    return entry.name.endsWith('.tsx') ? [full] : [];
});

/** Whether it may show words. What cannot be told from the source ({label}, {text(x)}) counts as words. */
function hasWords(node: ts.Node): boolean {
    if (ts.isJsxText(node)) return !!node.text.trim();
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) return node.children.some(hasWords);
    if (ts.isJsxExpression(node)) return !!node.expression && hasWords(node.expression);
    if (ts.isParenthesizedExpression(node)) return hasWords(node.expression);
    if (ts.isConditionalExpression(node)) return hasWords(node.whenTrue) || hasWords(node.whenFalse);
    if (ts.isBinaryExpression(node)) return hasWords(node.right);
    return ts.isStringLiteral(node) || ts.isTemplateExpression(node) || ts.isIdentifier(node)
        || ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) || ts.isCallExpression(node);
}

function nameless(file: string, source: string): string[] {
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const found: string[] = [];
    const look = (node: ts.Node) => {
        const tag = ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : null;
        if (tag) {
            const name = tag.tagName.getText();
            const props = tag.attributes.properties;
            const has = (key: string) => props.some(p => p.name?.getText() === key);
            // One that passes its props on gets its name where it is used
            const passesOn = props.some(ts.isJsxSpreadAttribute);
            const isNamed = has('aria-label') || has('aria-labelledby') || has('title') || (ts.isJsxElement(node) && node.children.some(hasWords));
            const isNamelessSwitch = name === 'Switch' && !has('aria-label') && !has('aria-labelledby') && !has('id');
            if (isNamelessSwitch || (BUTTONS.test(name) && !passesOn && !isNamed)) {
                found.push(`${path.relative(ROOT, file)}:${tree.getLineAndCharacterOfPosition(tag.getStart()).line + 1}`);
            }
        }
        ts.forEachChild(node, look);
    };
    look(tree);
    return found;
}

describe('names for screen readers (Prompt 91 §5)', () => {
    it('finds a button that has only an icon', () => {
        expect(nameless(path.join(ROOT, 'x.tsx'), '<button onClick={go}><X /></button>')).toEqual(['x.tsx:1']);
        expect(nameless(path.join(ROOT, 'x.tsx'), '<><button aria-label="Close"><X /></button><button>{busy ? <X /> : "Go"}</button></>')).toEqual([]);
    });

    it('every button and switch in the app has a name', () => {
        expect(files(ROOT).flatMap(file => nameless(file, fs.readFileSync(file, 'utf8')))).toEqual([]);
    });

    it('the two switches of a new block and the fold button say their state', () => {
        const read = (file: string) => fs.readFileSync(path.join(ROOT, 'app/app', file), 'utf8');
        expect(read('calendar/page.tsx')).toMatch(/role="switch" aria-checked=\{isAnchor\} aria-label="Recur weekly"/);
        expect(read('calendar/page.tsx')).toMatch(/role="switch" aria-checked=\{isLocked\} aria-label="Locked"/);
        expect(read('layout.tsx')).toMatch(/aria-label="Menu"\s+aria-expanded=\{!isSidebarCollapsed\}/);
    });
});
