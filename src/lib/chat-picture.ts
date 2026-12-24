/**
 * The user's own picture behind the coach chat: checked, made smaller, and kept in
 * this browser only. It is never uploaded.
 */
export const PICTURE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type PictureType = (typeof PICTURE_TYPES)[number];

const MAX_BYTES = 15 * 1024 * 1024;
const MAX_PIXELS = 50_000_000;
const MAX_SIDE = 1920;

const MESSAGES = {
    type: "That file type won't work. Use a JPG, PNG or WebP.",
    size: 'That picture is over 15 MB.',
    pixels: 'That picture is too large. Use one under 50 megapixels.',
    damaged: "That picture couldn't be opened. It may be damaged.",
};

/** Its message can be shown as it is. */
export class PictureError extends Error {
    constructor(public reason: keyof typeof MESSAGES) {
        super(MESSAGES[reason]);
        this.name = 'PictureError';
    }
}

const text = (bytes: Uint8Array, at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length));

/** What the first bytes say it is. The name and the type the browser gives can both be wrong. */
export function pictureType(bytes: Uint8Array): PictureType | null {
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    if (text(bytes, 0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
    if (text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 4) === 'WEBP') return 'image/webp';
    return null;
}

interface Header {
    pixels: number;
    /** False when the file stops before its own end. */
    complete: boolean;
}

function jpegHeader(bytes: Uint8Array, view: DataView): Header {
    let pixels = 0;
    let at = 2;
    while (at + 9 < bytes.length) {
        const marker = bytes[at + 1];
        // Padding, or stray bytes that some cameras leave between the parts
        if (bytes[at] !== 0xff || marker === 0xff || marker === 0) { at++; continue; }
        // Start of frame, in any of its forms
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
            pixels = view.getUint16(at + 5) * view.getUint16(at + 7);
        }
        if (marker === 0xda) {
            // The picture itself. Looking for the end only from here skips the one of a preview inside the file.
            for (let i = at; i + 1 < bytes.length; i++) {
                if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) return { pixels, complete: true };
            }
            return { pixels, complete: false };
        }
        at += 2 + view.getUint16(at + 2);
    }
    return { pixels, complete: false };
}

function pngHeader(bytes: Uint8Array, view: DataView): Header | null {
    if (bytes.length < 24 || text(bytes, 12, 4) !== 'IHDR') return null;
    const pixels = view.getUint32(16) * view.getUint32(20);
    let at = 8;
    while (at + 12 <= bytes.length) {
        if (text(bytes, at + 4, 4) === 'IEND') return { pixels, complete: true };
        at += 12 + view.getUint32(at);
    }
    return { pixels, complete: false };
}

function webpHeader(bytes: Uint8Array, view: DataView): Header | null {
    if (bytes.length < 30) return null;
    const complete = bytes.length >= view.getUint32(4, true) + 8;
    const uint24 = (at: number) => view.getUint16(at, true) + (bytes[at + 2] << 16);
    switch (text(bytes, 12, 4)) {
        case 'VP8X': return { pixels: (uint24(24) + 1) * (uint24(27) + 1), complete };
        case 'VP8 ': return { pixels: (view.getUint16(26, true) & 0x3fff) * (view.getUint16(28, true) & 0x3fff), complete };
        case 'VP8L': {
            const bits = view.getUint32(21, true);
            return { pixels: ((bits & 0x3fff) + 1) * (((bits >> 14) & 0x3fff) + 1), complete };
        }
        default: return null;
    }
}

/** Refuses what cannot be used, before anything is decoded: a huge picture could use up a phone's memory. */
export function checkPicture(bytes: Uint8Array): PictureType {
    if (bytes.length === 0) throw new PictureError('damaged');
    if (bytes.length > MAX_BYTES) throw new PictureError('size');
    const type = pictureType(bytes);
    if (!type) throw new PictureError('type');
    const read = { 'image/jpeg': jpegHeader, 'image/png': pngHeader, 'image/webp': webpHeader }[type];
    const header = read(bytes, new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    if (header && header.pixels > MAX_PIXELS) throw new PictureError('pixels');
    if (!header?.complete || !header.pixels) throw new PictureError('damaged');
    return type;
}

/** Never larger than it was. */
export function fitPicture(width: number, height: number) {
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
    new Promise<Blob | null>(done => canvas.toBlob(done, type, quality));

/** Drawn again from its pixels, which leaves the location and camera details behind. */
export async function preparePicture(file: Blob): Promise<Blob> {
    if (file.size > MAX_BYTES) throw new PictureError('size');
    let bitmap: ImageBitmap;
    let type: PictureType;
    try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        type = checkPicture(bytes);
        // Phones often store the rotation beside the picture instead of turning it
        bitmap = await createImageBitmap(new Blob([bytes], { type }), { imageOrientation: 'from-image' });
    } catch (err) {
        throw err instanceof PictureError ? err : new PictureError('damaged');
    }
    try {
        if (bitmap.width * bitmap.height > MAX_PIXELS) throw new PictureError('pixels');
        const canvas = document.createElement('canvas');
        Object.assign(canvas, fitPicture(bitmap.width, bitmap.height));
        const context = canvas.getContext('2d');
        if (!context) throw new PictureError('damaged');
        context.imageSmoothingQuality = 'high';
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

        // A browser that cannot write WebP gives a PNG instead. Only see-through pictures need that.
        let result = await toBlob(canvas, 'image/webp', 0.85);
        if (result?.type !== 'image/webp' && type === 'image/jpeg') result = await toBlob(canvas, 'image/jpeg', 0.85);
        canvas.width = canvas.height = 0; // Safari holds on to the memory otherwise
        if (!result) throw new PictureError('damaged');
        return result;
    } finally {
        bitmap.close();
    }
}

const STORE = 'pictures';
const OPEN_WITHIN = 3000;

function openPictures(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('plannrai-chat', 1);
        // Some browsers never answer when storage is blocked
        const timer = setTimeout(() => reject(new Error('IndexedDB did not open')), OPEN_WITHIN);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE);
        request.onsuccess = () => { clearTimeout(timer); resolve(request.result); };
        request.onerror = () => { clearTimeout(timer); reject(request.error); };
    });
}

async function withPictures<T>(mode: IDBTransactionMode, ask: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await openPictures();
    try {
        return await new Promise<T>((resolve, reject) => {
            const transaction = db.transaction(STORE, mode);
            const request = ask(transaction.objectStore(STORE));
            transaction.oncomplete = () => resolve(request.result);
            transaction.onerror = transaction.onabort = () => reject(transaction.error);
        });
    } finally {
        db.close();
    }
}

/** One per user, under the user's id. */
export const loadPicture = async (userId: string): Promise<Blob | null> => {
    const saved = await withPictures<unknown>('readonly', store => store.get(userId));
    return saved instanceof Blob ? saved : null;
};
export const storePicture = (userId: string, picture: Blob) => withPictures('readwrite', store => store.put(picture, userId));
export const deletePicture = (userId: string) => withPictures('readwrite', store => store.delete(userId));
