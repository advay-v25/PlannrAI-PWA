import { forgetBriefing, keepBriefing, keptBriefing } from '../kept-briefing';

const storage = new Map<string, string>();
beforeEach(() => {
    storage.clear();
    (global as any).localStorage = {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => { storage.set(k, v); },
        removeItem: (k: string) => { storage.delete(k); },
    };
});
afterAll(() => { delete (global as any).localStorage; });

it('is there again for the same person on the same day, and for nobody else', () => {
    keepBriefing('u1', '2026-12-30', { briefing: 'Gym at 15:00.', tone: 'calm', priorities: ['Gym'] });
    expect(keptBriefing('u1', '2026-12-30')).toMatchObject({ briefing: 'Gym at 15:00.', tone: 'calm', priorities: ['Gym'] });
    expect(keptBriefing('u1', '2026-12-31')).toBeNull();
    expect(keptBriefing('u2', '2026-12-30')).toBeNull();
    forgetBriefing();
    expect(keptBriefing('u1', '2026-12-30')).toBeNull();
});

it('does without when storage is blocked or holds something else', () => {
    storage.set('plannr:briefing', '{broken');
    expect(keptBriefing('u1', '2026-12-30')).toBeNull();
    (global as any).localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
    expect(keptBriefing('u1', '2026-12-30')).toBeNull();
    expect(() => { keepBriefing('u1', '2026-12-30', { briefing: 'x' }); forgetBriefing(); }).not.toThrow();
});
