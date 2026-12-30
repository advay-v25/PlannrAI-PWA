/**
 * A page can be used while it is still being loaded. An answer that was asked for before a change does not have that
 * change in it, so it must not come over it: it is thrown away, and asked for again when everything is saved.
 */
export function lateAnswers(loadAgain: () => void) {
    let loads = 0, changes = 0, saving = 0, isDue = false;
    const again = () => {
        if (saving > 0) { isDue = true; return; }
        isDue = false;
        loadAgain();
    };
    return {
        /** Call it when asking. What it returns says whether the answer, or the failure, still counts. */
        ask() {
            const load = ++loads, change = changes;
            return () => {
                // A newer one is on its way, or was there first
                if (load !== loads) return false;
                if (saving === 0 && change === changes) return true;
                again();
                return false;
            };
        },
        /** Around the saving of something that is on the screen already. */
        async change<T>(work: Promise<T>): Promise<T> {
            changes++;
            saving++;
            try {
                return await work;
            } finally {
                changes++;
                saving--;
                if (isDue && saving === 0) again();
            }
        },
    };
}
