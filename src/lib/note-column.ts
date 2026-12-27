import { closestCorners, type ClientRect, type CollisionDetection } from '@dnd-kit/core';

type Span = Pick<ClientRect, 'left' | 'width'>;

/**
 * The column a held note lies over, or -1 without columns. The board shows no more than `seen`, and on
 * a phone most of the note can be outside it, so it counts as far inside as it fits.
 */
export function columnUnder(note: Span, columns: Span[], seen?: Span): number {
    const left = !seen ? note.left : Math.max(seen.left, Math.min(seen.left + seen.width - note.width, note.left));
    const covered = columns.map(c => Math.min(left + note.width, c.left + c.width) - Math.max(left, c.left));
    return covered.indexOf(Math.max(...covered));
}

/** Only the column under a note and the notes in it. By their corners alone, a full column would win from an empty one beside it. */
export const inColumnUnder = (columns: string[], seen: () => Span | undefined): CollisionDetection => args => {
    const rects = columns.map(id => args.droppableRects.get(id)).filter(rect => !!rect);
    const column = rects[columnUnder(args.collisionRect, rects, seen())];
    if (!column) return closestCorners(args);
    return closestCorners({
        ...args,
        droppableContainers: args.droppableContainers.filter(({ id }) => {
            const rect = args.droppableRects.get(id);
            if (!rect) return false;
            const middle = rect.left + rect.width / 2;
            return middle >= column.left && middle <= column.left + column.width;
        }),
    });
};
