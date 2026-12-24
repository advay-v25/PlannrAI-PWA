/**
 * What to call the user. `profiles` stores `full_name` and `preferred_name`;
 * there is no `first_name` column, and selecting one fails the whole query.
 */
export function getFirstName(
    profile: { full_name?: string | null; preferred_name?: string | null } | null | undefined,
    fallback = ''
): string {
    return profile?.preferred_name?.trim() || (profile?.full_name || '').trim().split(/\s+/)[0] || fallback;
}
