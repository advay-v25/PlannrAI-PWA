/** What the user calls their coach. Kept in `profiles.bio_data.coach_name`; missing or empty means Donna. */
export const DEFAULT_COACH_NAME = 'Donna';
export const COACH_NAME_MAX = 20;
export const COACH_NAME_HELP = `Use letters, numbers and spaces, up to ${COACH_NAME_MAX} characters.`;

/**
 * The name, tidied, or null if it cannot be one. It goes into the AI's instructions,
 * so it is cleaned when it is saved and again whenever it is read.
 */
export function cleanCoachName(input: unknown): string | null {
    if (typeof input !== 'string') return null;
    const name = input.normalize('NFC').replace(/ +/g, ' ').replace(/^ | $/g, '');
    // \p{M}: the vowel signs in names like प्रिया
    return new RegExp(`^[\\p{L}\\p{M}\\p{N} .'’-]{1,${COACH_NAME_MAX}}$`, 'u').test(name) && /\p{L}/u.test(name) ? name : null;
}

export const getCoachName = (profile: { bio_data?: unknown } | null | undefined): string =>
    cleanCoachName((profile?.bio_data as { coach_name?: unknown } | null | undefined)?.coach_name) ?? DEFAULT_COACH_NAME;

/** For the avatar: the first letter, so "J.A.R.V.I.S." is J. */
export const coachInitial = (name: string): string => (name.match(/\p{L}/u)?.[0] ?? 'D').toUpperCase();
