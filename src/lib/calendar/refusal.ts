const OVERLAP = /^Overlap detected on \S+ between "(.*)" \((\d\d:\d\d)[\d:]*-(\d\d:\d\d)[\d:]*\) and "(.*)" \((\d\d:\d\d)[\d:]*-(\d\d:\d\d)[\d:]*\)$/;

/**
 * Why a block could not go somewhere, for a person: what is there already, and when. `mine` is the block that was placed.
 * The way to something counts too, so what is in the way need not be at the same time.
 */
export function refusal(errors: string[] | undefined, mine?: { title?: string | null; start_time?: string | null }): string | undefined {
    const first = errors?.[0];
    if (!first?.startsWith('Overlap')) return first;
    const isMine = (title: string, start: string) => title === (mine?.title ?? '') && start === (mine?.start_time ?? '').slice(0, 5);
    const there = new Set<string>();
    for (const error of errors!) {
        const [, a, aStart, aEnd, b, bStart, bEnd] = error.match(OVERLAP) ?? [];
        if (!a) continue;
        if (isMine(a, aStart)) there.add(`"${b}", ${bStart} to ${bEnd}`);
        else if (isMine(b, bStart)) there.add(`"${a}", ${aStart} to ${aEnd}`);
    }
    return there.size ? `Already there: ${[...there].join(', and ')}.` : 'Something is already at that time';
}
