import list from './models.json';

/**
 * Every AI model the app uses. The names live in models.json and nowhere else, because
 * `npm run check-ai` reads them too. Each can be changed with the variable in `env`.
 *
 * Chosen on 30 December 2026 from what `npm run check-ai` showed with the free plans:
 * a stable, quick model that gives right JSON goes before a clever one that is slow.
 * Of the two from Google the older one comes first for the coach: it took 1 to 3 seconds each
 * time, the newer one sometimes 10 to 13.
 *
 * The order of "read" was measured on 31 December 2026 with `npm run coach-exam -- --model=…`: 30
 * messages in which the right block matters. Right answers first, then speed, and the first two
 * from different companies. The table is in UNATTENDED_REPORT.md, section 33.
 */
export type ServiceName = keyof typeof list.services;
export type ModelId = keyof typeof list.models;

/**
 * What the answer is for, which decides who is asked first.
 * - read: every message to the coach. Fast, and above all good at picking the right block.
 * - move: the rare block that fits nowhere this week.
 * - quick: a short question the user waits for.
 * - work: other things the user waits for, such as a review. Starts with another model than the reader.
 * - background: nobody waits for it, so it never takes a call the coach could need.
 */
export type Purpose = keyof typeof list.lists;

export interface Model {
    id: ModelId;
    service: ServiceName;
    name: string;
    /** The tokens it takes in one go, and in one minute on the free plan. */
    maxInput: number;
    perMinute: number;
    /** To guess the size of a request. On the low side, so that the guess is never too small. */
    charsPerToken: number;
    /** It thinks before it answers, and that counts as part of the answer. */
    thinks: boolean;
    /** What only this model accepts. */
    extra: Record<string, unknown>;
}

export const urlOf = (service: ServiceName) => `${list.services[service].url}/chat/completions`;

/** The names of the variables that may hold a key for this service. */
export const keysOf = (service: ServiceName): string[] => list.services[service].keys;

export function modelsFor(purpose: Purpose): Model[] {
    return list.lists[purpose].map(id => {
        const { env, ...model } = list.models[id as ModelId];
        return { ...model, id: id as ModelId, service: model.service as ServiceName, name: process.env[env] || model.name };
    });
}

/** Is there a key for any service at all? */
export const hasAnyKey = () => Object.keys(list.services).some(s => keysOf(s as ServiceName).some(k => !!process.env[k]));
