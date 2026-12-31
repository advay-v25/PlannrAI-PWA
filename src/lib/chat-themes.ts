/**
 * How the coach chat looks: seven bubble colours, each with a solid background and
 * a gradient made for it. The user's choice is kept in `profiles.bio_data.chat_theme`.
 */
export type ChatMode = 'dark' | 'light';

interface Colours {
    me: string;
    meText: string;
    them: string;
    solid: string;
    gradient: string;
}

export const CHAT_THEMES = [
    {
        id: 'plum', name: 'Deep plum',
        dark: {
            me: '#4f2574', meText: '#ffffff', them: '#150a1b', solid: '#812bb6',
            gradient: [
                'radial-gradient(circle at 100% 100%,#ff5fa8 0%,#ff5fa800 75%)',
                'radial-gradient(circle at 70% 62%,#c02fe0 0%,#c02fe000 70%)',
                'radial-gradient(circle at 100% 10%,#6a22d9 0%,#6a22d900 60%)',
                'radial-gradient(circle at 0% 0%,#16042e 0%,#16042e00 60%)',
                '#2a0a57',
            ].join(', '),
        },
        light: {
            me: '#4f2574', meText: '#ffffff', them: '#ffffff', solid: '#cfa4ea',
            gradient: [
                'radial-gradient(circle at 100% 100%,#ff8fc4 0%,#ff8fc400 75%)',
                'radial-gradient(circle at 60% 60%,#d58bff 0%,#d58bff00 65%)',
                'radial-gradient(circle at 100% 0%,#8f7bff 0%,#8f7bff00 60%)',
                'radial-gradient(circle at 0% 0%,#ffe0f7 0%,#ffe0f700 60%)',
                '#c79bff',
            ].join(', '),
        },
    },
    {
        id: 'midnight', name: 'Midnight blue',
        dark: {
            me: '#223677', meText: '#ffffff', them: '#0a0e1a', solid: '#1e4bc9',
            gradient: [
                'radial-gradient(circle at 100% 100%,#38e1ff 0%,#38e1ff00 70%)',
                'radial-gradient(circle at 75% 60%,#2b7dff 0%,#2b7dff00 65%)',
                'radial-gradient(circle at 100% 0%,#5b3bff 0%,#5b3bff00 55%)',
                'radial-gradient(circle at 0% 0%,#030a2b 0%,#030a2b00 65%)',
                '#0d2a9c',
            ].join(', '),
        },
        light: {
            me: '#223677', meText: '#ffffff', them: '#ffffff', solid: '#98b0f0',
            gradient: [
                'radial-gradient(circle at 100% 100%,#5ff0ff 0%,#5ff0ff00 75%)',
                'radial-gradient(circle at 70% 55%,#5c9bff 0%,#5c9bff00 65%)',
                'radial-gradient(circle at 100% 0%,#9d8cff 0%,#9d8cff00 60%)',
                'radial-gradient(circle at 0% 0%,#dff6ff 0%,#dff6ff00 60%)',
                '#7db4ff',
            ].join(', '),
        },
    },
    {
        id: 'copper', name: 'Copper',
        dark: {
            me: '#9d5525', meText: '#ffffff', them: '#160c08', solid: '#70290a',
            gradient: [
                'radial-gradient(circle at 0% 100%,#ffb347 0%,#ffb34700 75%)',
                'radial-gradient(circle at 0% 40%,#f2561d 0%,#f2561d00 70%)',
                'radial-gradient(circle at 100% 0%,#3b0a12 0%,#3b0a1200 65%)',
                'radial-gradient(circle at 100% 100%,#2a0a02 0%,#2a0a0200 60%)',
                '#7a1f04',
            ].join(', '),
        },
        light: {
            me: '#9d5525', meText: '#ffffff', them: '#ffffff', solid: '#f4a380',
            gradient: [
                'radial-gradient(circle at 0% 0%,#ffe08a 0%,#ffe08a00 65%)',
                'radial-gradient(circle at 100% 100%,#ffb3a0 0%,#ffb3a000 70%)',
                'radial-gradient(circle at 0% 100%,#ff6a4a 0%,#ff6a4a00 65%)',
                'radial-gradient(circle at 100% 0%,#ffc9a3 0%,#ffc9a300 60%)',
                '#ff9a66',
            ].join(', '),
        },
    },
    {
        id: 'ocean', name: 'Ocean',
        dark: {
            me: '#0f6885', meText: '#ffffff', them: '#071013', solid: '#04465d',
            gradient: [
                'radial-gradient(circle at 0% 0%,#4df0b4 0%,#4df0b400 70%)',
                'radial-gradient(circle at 20% 60%,#0fa5b8 0%,#0fa5b800 65%)',
                'radial-gradient(circle at 100% 30%,#02222e 0%,#02222e00 60%)',
                'radial-gradient(circle at 100% 100%,#0a2a66 0%,#0a2a6600 70%)',
                '#04566a',
            ].join(', '),
        },
        light: {
            me: '#0f6885', meText: '#ffffff', them: '#ffffff', solid: '#4bc9f7',
            gradient: [
                'radial-gradient(circle at 0% 100%,#4d8dff 0%,#4d8dff00 75%)',
                'radial-gradient(circle at 0% 0%,#b9ffd9 0%,#b9ffd900 60%)',
                'radial-gradient(circle at 100% 0%,#8df5e0 0%,#8df5e000 65%)',
                'radial-gradient(circle at 100% 100%,#a8e4ff 0%,#a8e4ff00 60%)',
                '#56d3e8',
            ].join(', '),
        },
    },
    {
        id: 'gold', name: 'Gold',
        dark: {
            me: '#f6b81e', meText: '#1f1602', them: '#120e07', solid: '#7a4905',
            gradient: [
                'radial-gradient(circle at 0% 0%,#ffe45c 0%,#ffe45c00 75%)',
                'radial-gradient(circle at 25% 65%,#ff9500 0%,#ff950000 65%)',
                'radial-gradient(circle at 100% 20%,#3a1400 0%,#3a140000 60%)',
                'radial-gradient(circle at 100% 100%,#7a1405 0%,#7a140500 70%)',
                '#8a4300',
            ].join(', '),
        },
        light: {
            me: '#f6b81e', meText: '#1f1602', them: '#ffffff', solid: '#cc7a08',
            gradient: [
                'radial-gradient(circle at 0% 0%,#fff07a 0%,#fff07a00 75%)',
                'radial-gradient(circle at 0% 100%,#ffb52e 0%,#ffb52e00 65%)',
                'radial-gradient(circle at 100% 100%,#a8280f 0%,#a8280f00 70%)',
                'radial-gradient(circle at 100% 0%,#c25a08 0%,#c25a0800 65%)',
                '#e07a10',
            ].join(', '),
        },
    },
    {
        id: 'slate', name: 'Slate',
        dark: {
            me: '#475569', meText: '#ffffff', them: '#0a0e15', solid: '#1d2b40',
            gradient: [
                'radial-gradient(circle at 0% 100%,#a9d0ff 0%,#a9d0ff00 75%)',
                'radial-gradient(circle at 20% 40%,#5a86c9 0%,#5a86c900 65%)',
                'radial-gradient(circle at 100% 0%,#0a1020 0%,#0a102000 65%)',
                'radial-gradient(circle at 100% 100%,#2b2559 0%,#2b255900 60%)',
                '#23406e',
            ].join(', '),
        },
        light: {
            me: '#475569', meText: '#ffffff', them: '#ffffff', solid: '#9eb5d4',
            gradient: [
                'radial-gradient(circle at 0% 100%,#6f8fd8 0%,#6f8fd800 75%)',
                'radial-gradient(circle at 0% 0%,#ffffff 0%,#ffffff00 60%)',
                'radial-gradient(circle at 100% 0%,#c5dcf7 0%,#c5dcf700 65%)',
                'radial-gradient(circle at 100% 100%,#cdc6f5 0%,#cdc6f500 60%)',
                '#a3bfe6',
            ].join(', '),
        },
    },
    {
        id: 'mono', name: 'Black and white',
        dark: {
            me: '#f1f1f4', meText: '#111114', them: '#1d1d1f', solid: '#000000',
            gradient: [
                'radial-gradient(circle at 0% 100%,#ffffff 0%,#ffffff00 80%)',
                'radial-gradient(circle at 10% 40%,#9a9a9a 0%,#9a9a9a00 60%)',
                'radial-gradient(circle at 100% 0%,#000000 0%,#00000000 75%)',
                'radial-gradient(circle at 100% 100%,#0c0c0c 0%,#0c0c0c00 60%)',
                '#3a3a3a',
            ].join(', '),
        },
        light: {
            me: '#111114', meText: '#ffffff', them: '#ffffff', solid: '#cccccc',
            gradient: [
                'radial-gradient(circle at 0% 100%,#3d3d3d 0%,#3d3d3d00 75%)',
                'radial-gradient(circle at 0% 30%,#8a8a8a 0%,#8a8a8a00 55%)',
                'radial-gradient(circle at 100% 0%,#ffffff 0%,#ffffff00 75%)',
                'radial-gradient(circle at 100% 100%,#f2f2f2 0%,#f2f2f200 65%)',
                '#bdbdbd',
            ].join(', '),
        },
    },
] as const satisfies readonly ({ id: string; name: string } & Record<ChatMode, Colours>)[];

export type ChatThemeId = (typeof CHAT_THEMES)[number]['id'];

/** `none` is the normal page background. */
export const CHAT_BACKGROUNDS = ['solid', 'gradient', 'none'] as const;
/** `picture` is the user's own, kept in the browser where it was added. */
export type ChatBackground = (typeof CHAT_BACKGROUNDS)[number] | 'picture';

export interface ChatTheme {
    color: ChatThemeId;
    background: ChatBackground;
    /** How far the picture is dimmed, in percent. */
    dim?: number;
}

export const MAX_DIM = 70;
export const DEFAULT_DIM = 20;

export const DEFAULT_CHAT_THEME: ChatTheme = { color: 'midnight', background: 'gradient' };

/**
 * The theme, or null if it is not one. Checked when it is saved and again whenever
 * it is read: only ids from the table above and a whole number get any further.
 */
export function cleanChatTheme(input: unknown): ChatTheme | null {
    if (!input || typeof input !== 'object') return null;
    const { color, background, dim } = input as Record<string, unknown>;
    const theme = CHAT_THEMES.find(t => t.id === color);
    const kind = [...CHAT_BACKGROUNDS, 'picture' as const].find(b => b === background);
    if (dim !== undefined && !(Number.isInteger(dim) && Number(dim) >= 0 && Number(dim) <= MAX_DIM)) return null;
    return theme && kind ? { color: theme.id, background: kind, ...(dim !== undefined && { dim: Number(dim) }) } : null;
}

export const getChatTheme = (profile: { bio_data?: unknown } | null | undefined): ChatTheme =>
    cleanChatTheme((profile?.bio_data as { chat_theme?: unknown } | null | undefined)?.chat_theme) ?? DEFAULT_CHAT_THEME;

export const chatColours = (color: ChatThemeId, mode: ChatMode): Colours =>
    CHAT_THEMES.find(t => t.id === color)![mode];

const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5]
        .map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** From 1 to 21, as WCAG counts it. */
export function contrast(a: string, b: string): number {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (light + 0.05) / (dark + 0.05);
}

export type ChatVars = Record<`--${string}`, string>;

/**
 * The CSS variables for the chat, its history and the theme panel. Everything there gets its colours from these.
 * `picture` is an object URL: undefined while it is being looked up, null when this browser has none.
 */
export function chatThemeVars({ color, background, dim = DEFAULT_DIM }: ChatTheme, mode: ChatMode, picture?: string | null): ChatVars {
    const dark = mode === 'dark';
    const { me, meText, them, solid, gradient } = chatColours(color, mode);
    const themText = dark ? '#ffffff' : '#18181b';
    const line = dark ? 'rgba(255,255,255,.26)' : 'rgba(0,0,0,.14)';
    const onSolid = dark ? '#ffffff' : '#111114';
    const plain = background === 'none';
    const labelled = background === 'gradient' || background === 'picture';
    const shade = `rgba(${dark ? '0,0,0' : '255,255,255'},${dim / 100})`;
    // The gradient shows through the see-through parts of a picture, and stands in for a missing one
    const behind = {
        none: 'var(--color-bg-primary)',
        solid,
        gradient,
        picture: picture ? `linear-gradient(${shade}, ${shade}), url("${picture}") center / cover no-repeat, ${gradient}`
            : picture === null ? gradient : 'var(--color-bg-primary)',
    }[background];

    return {
        '--bubble-me': me,
        '--bubble-me-text': meText,
        // Gold is close to the bright side of its own gradient
        '--bubble-me-line': color === 'gold' ? 'rgba(60,20,0,.45)' : line,
        // Without a background, --bubble-them is the one from globals.css
        ...(plain ? {} : { '--bubble-them': them }),
        '--bubble-them-text': themText,
        '--bubble-line': line,
        '--chat-background': behind,
        '--chat-surface': plain ? 'var(--color-bg-primary)' : them,
        '--chat-ring': onSolid,
        // The user's colour, where it can be seen on a surface
        '--chat-icon': contrast(me, them) >= 3 ? me : themText,
        // Small text between the bubbles: on its own on one colour, on a label over anything else
        '--chat-note': labelled ? them : 'transparent',
        '--chat-note-line': labelled ? line : 'transparent',
        '--chat-note-text': plain ? 'var(--text-tertiary)' : background === 'solid' ? onSolid : themText,
        // The same over the bubbles, always on --chat-surface
        '--chat-when-text': plain ? 'var(--text-secondary)' : themText,
        '--chat-note-error': background === 'solid' ? onSolid : dark ? '#fca5a5' : '#b91c1c',
    };
}
