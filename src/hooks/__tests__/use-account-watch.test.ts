/** Prompt 68: an open tab notices that someone else signed in. */
import { whereTo } from '../use-account-watch';

it.each([
    ['same account', 'a', null, 'a', 'stay'],
    ['SIGNED_IN for the same person, as when a tab is shown again', 'a', 'SIGNED_IN', 'a', 'stay'],
    ['session renewed', 'a', 'TOKEN_REFRESHED', 'a', 'stay'],
    ['another account, seen on focus', 'a', null, 'b', 'home'],
    ['another account, by event', 'a', 'SIGNED_IN', 'b', 'home'],
    ['signed out', 'a', 'SIGNED_OUT', null, 'login'],
    ['signed out before any account was seen', null, 'SIGNED_OUT', null, 'login'],
    ['no session, but no event', 'a', null, null, 'stay'],
    ['no session yet when the page opens', 'a', 'INITIAL_SESSION', null, 'stay'],
    ['first account seen', null, 'INITIAL_SESSION', 'a', 'stay'],
    ['no account seen yet', null, null, null, 'stay'],
] as const)('%s', (_what, page, event, now, expected) => {
    expect(whereTo(page, event, now)).toBe(expected);
});
