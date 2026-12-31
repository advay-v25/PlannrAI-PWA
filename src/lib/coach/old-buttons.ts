interface Answer {
    id: string;
    options?: Array<{ another?: unknown }> | null;
    /** Null once the change was undone */
    undoToken?: string | null;
    /** The blocks this answer changed */
    changed?: string[];
}

/**
 * The answers, oldest first, whose "Another time" is about a place that is not the block's any more:
 * a newer answer changed that block, or what it is about was undone.
 */
export function oldButtons(messages: Answer[]): Set<string> {
    const old = new Set<string>(), since = new Set<string>();
    const standing = new Set(messages.flatMap(m => m.undoToken ?? []));
    for (let i = messages.length - 1; i >= 0; i--) {
        const { id, options, undoToken, changed = [] } = messages[i];
        const another = options?.find(o => o.another)?.another as { request?: { block_id?: string }; token?: string } | undefined;
        const block = another?.request?.block_id;
        if (block) {
            const undone = changed.includes(block) ? !undoToken
                // "Another time, or should I put it back?" is about the change before it
                : !!another.token && !standing.has(another.token) && messages.slice(0, i).some(m => m.changed?.includes(block));
            if (undone || since.has(block)) old.add(id);
        }
        changed.forEach(b => since.add(b));
    }
    return old;
}
