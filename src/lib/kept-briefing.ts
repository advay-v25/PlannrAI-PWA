/**
 * The briefing on Home costs a call to an AI, so there is one for each person and day.
 * It is kept in the browser, and only the newest one.
 */
const KEY = 'plannr:briefing';

export interface Briefing { briefing: string; tone?: string; priorities?: string[] }

export function keptBriefing(userId: string, day: string): Briefing | null {
    try {
        const kept = JSON.parse(localStorage.getItem(KEY) || 'null');
        return kept?.userId === userId && kept.day === day && typeof kept.briefing === 'string' ? kept : null;
    } catch {
        return null; // Blocked, or not ours
    }
}

export function keepBriefing(userId: string, day: string, { briefing, tone, priorities }: Briefing) {
    try {
        localStorage.setItem(KEY, JSON.stringify({ userId, day, briefing, tone, priorities }));
    } catch { /* storage is blocked or full */ }
}

/** It names what someone has planned, so it goes when they sign out. */
export function forgetBriefing() {
    try {
        localStorage.removeItem(KEY);
    } catch { /* storage is blocked */ }
}
