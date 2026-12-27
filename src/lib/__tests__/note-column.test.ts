import { columnUnder, inColumnUnder } from '../note-column';

const row = (count: number, width: number, gap: number, from: number) => Array.from({ length: count }, (_, i) => ({ left: from + i * (width + gap), width }));

describe('the column a held note lies over', () => {
    it('is the one it covers most on a laptop', () => {
        const columns = row(5, 200, 16, 300);
        const seen = { left: 270, width: 1170 };
        expect([300, 405, 415, 516, 1164].map(left => columnUnder({ left, width: 200 }, columns, seen))).toEqual([0, 0, 1, 1, 4]);
    });

    it('is the one in the middle of a phone, also with a finger at the edge', () => {
        const seen = { left: 0, width: 390 };
        // The second column is in the middle, and the note hangs from its left end
        const columns = row(5, 340, 10, 25 - 350);
        for (const left of [355, 200, 25, -200, -320]) expect(columnUnder({ left, width: 340 }, columns, seen)).toBe(1);
    });

    it('counts an empty column beside a full one', () => {
        const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height });
        const rects = new Map<string, any>([['teal', rect(0, 0, 200, 700)], ['purple', rect(216, 0, 200, 700)], ['full', rect(0, 60, 200, 100)]]);
        const args: any = { collisionRect: rect(150, 60, 200, 100), droppableRects: rects, droppableContainers: [...rects.keys()].map(id => ({ id })) };
        expect(inColumnUnder(['teal', 'purple'], () => undefined)(args).map(c => c.id)).toEqual(['purple']);
    });
});
