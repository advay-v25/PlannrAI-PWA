/**
 * For a write that is only bookkeeping: a failure is logged and the work goes on.
 * Supabase returns errors instead of throwing them, so a try/catch around the
 * write never sees one. Not for anything the user is told has worked.
 */
export async function orLog(
    write: PromiseLike<{ error: { message: string } | null }>, what: string
): Promise<boolean> {
    try {
        const { error } = await write;
        if (!error) return true;
        console.error(`[DB] Could not save ${what}: ${error.message}`);
    } catch (e: any) {
        console.error(`[DB] Could not save ${what}: ${e?.message || e}`);
    }
    return false;
}
