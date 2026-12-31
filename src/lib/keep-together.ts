/** For a text that is shown: a number stays on one line with its unit, and so do "1h 30m" and "08:00–10:00". */
export const keepTogether = (text: string) =>
    text
        .replace(/(\d[hm]?) (?=(?:\d+m|h|m|mins?|minutes?|hours?|days?|weeks?|blocks?|times|AM|PM|am|pm)\b)/g, '$1\u00a0')
        .replace(/(\d)([–-])(?=\d)/g, '$1\u2060$2\u2060');
