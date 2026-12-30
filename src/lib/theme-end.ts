import { chatColours, DEFAULT_DIM, type ChatMode, type ChatTheme } from '@/lib/chat-themes';

type Rgb = [number, number, number];
const read = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const write = (rgb: Rgb) => `#${rgb.map(c => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
const mix = (over: Rgb, under: Rgb, alpha: number) => over.map((c, i) => c * alpha + under[i] * (1 - alpha)) as Rgb;
const average = (all: Rgb[]) => all[0].map((_, i) => all.reduce((sum, c) => sum + c[i], 0) / all.length) as Rgb;

/** A phone. Another shape changes the colours only a little. */
const [WIDTH, HEIGHT] = [390, 844];
const CIRCLE = /circle at (\d+)% (\d+)%,(#[0-9a-f]{6}) 0%,#[0-9a-f]{8} (\d+)%/g;

/** The colour of one of our gradients at a point: circles that fade out, over one colour. */
export function gradientAt(gradient: string, x: number, y: number): string {
    const circles = [...gradient.matchAll(CIRCLE)].reverse();
    return write(circles.reduce((under, [, cx, cy, colour, end]) => {
        const [left, top] = [(Number(cx) / 100) * WIDTH, (Number(cy) / 100) * HEIGHT];
        const toCorner = Math.hypot(Math.max(left, WIDTH - left), Math.max(top, HEIGHT - top));
        const way = Math.hypot(x * WIDTH - left, y * HEIGHT - top) / (toCorner * Number(end) / 100);
        return mix(read(colour), under, Math.max(0, 1 - way));
    }, read(gradient.slice(-7))));
}

/** The one colour that comes closest to the lower end of a gradient. */
export const gradientEnd = (gradient: string) =>
    write(average([0.1, 0.3, 0.5, 0.7, 0.9].map(x => read(gradientAt(gradient, x, 1)))));

/** The one colour in which the background of the chat ends. For a picture it is that of the gradient under it. */
export function chatEnd({ color, background }: ChatTheme, mode: ChatMode): string {
    const { solid, gradient } = chatColours(color, mode);
    return background === 'none' ? 'var(--color-bg-primary)' : background === 'solid' ? solid : gradientEnd(gradient);
}

/** The same for a picture that fills the screen. Null when it cannot be read. */
export async function pictureEnd(url: string, { dim = DEFAULT_DIM }: ChatTheme, mode: ChatMode): Promise<string | null> {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const pen = canvas.getContext('2d', { willReadFrequently: true });
    if (!pen) return null;
    // What can be seen of it, with its middle in the middle, and the lowest part of that
    const scale = Math.max(innerWidth / image.naturalWidth, innerHeight / image.naturalHeight);
    const [width, height] = [innerWidth / scale, innerHeight / scale];
    const strip = height * 0.04;
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(image, (image.naturalWidth - width) / 2, (image.naturalHeight + height) / 2 - strip, width, strip, 0, 0, 1, 1);
    const [r, g, b, alpha] = pen.getImageData(0, 0, 1, 1).data;
    if (alpha < 255) return null;
    return write(mix(mode === 'dark' ? [0, 0, 0] : [255, 255, 255], [r, g, b], dim / 100));
}
