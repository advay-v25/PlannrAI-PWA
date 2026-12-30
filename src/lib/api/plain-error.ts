/** A sentence the app wrote itself, for the person who reads it: "Could not find a 30m gap on Friday." */
export class PlainError extends Error {}

/** What may be shown. The database's own text names tables, columns and rules: that goes to the log. */
export function plain(error: unknown, otherwise: string): string {
    return error instanceof PlainError ? error.message : otherwise;
}
