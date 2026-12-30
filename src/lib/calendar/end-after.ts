const minutes = (time: string) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };

/** The end of a block when its start is changed: it stays as long as it was, and ends on the same day. */
export function endAfter(start: string, end: string, newStart: string): string {
    if (!start || !end || !newStart) return end;
    const length = minutes(end) - minutes(start);
    if (length <= 0) return end;
    const ends = Math.min(minutes(newStart) + length, 23 * 60 + 59);
    return `${String(Math.floor(ends / 60)).padStart(2, '0')}:${String(ends % 60).padStart(2, '0')}`;
}
