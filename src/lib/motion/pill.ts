import { springOn, type Spring } from './spring';

export interface Pill {
    top: Spring;
    bottom: Spring;
}

export interface Span {
    top: number;
    bottom: number;
}

/** The edge in front is pulled hard, the one behind follows. */
const FRONT = { stiffness: 520, damping: 38 };
const BACK = { stiffness: 190, damping: 26 };

export const pillAt = ({ top, bottom }: Span): Pill => ({ top: { at: top, speed: 0 }, bottom: { at: bottom, speed: 0 } });

const middle = ({ top, bottom }: Span) => (top + bottom) / 2;

export const isGoingDown = (pill: Pill, to: Span) => middle(to) >= middle({ top: pill.top.at, bottom: pill.bottom.at });

/** A little later. Down the lower edge leads, up the upper one. */
export function movePill(pill: Pill, to: Span, isDown: boolean, seconds: number): Pill {
    const upper = isDown ? BACK : FRONT, lower = isDown ? FRONT : BACK;
    return {
        top: springOn(pill.top, to.top, upper.stiffness, upper.damping, seconds),
        bottom: springOn(pill.bottom, to.bottom, lower.stiffness, lower.damping, seconds),
    };
}

/** Has its front come as far as the middle of where it goes? */
export const hasReached = (pill: Pill, to: Span, isDown: boolean) =>
    isDown ? pill.bottom.at >= middle(to) : pill.top.at <= middle(to);

export const isAtRest = (pill: Pill, to: Span) =>
    [{ edge: pill.top, end: to.top }, { edge: pill.bottom, end: to.bottom }].every(({ edge, end }) => Math.abs(edge.at - end) < 0.2 && Math.abs(edge.speed) < 4);
