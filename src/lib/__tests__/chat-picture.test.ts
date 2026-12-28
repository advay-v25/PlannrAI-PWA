/** Prompt 65: what may become a chat background. Resizing and removing the location need a browser and were checked there. */
import { checkPicture, fitPicture, pictureType } from '../chat-picture';

/** Real 12 by 8 pictures. */
const FILES = {
    jpeg: '/9j/2wBDACgcHiMeGSgjISMtKygwPGRBPDc3PHtYXUlkkYCZlo+AjIqgtObDoKrarYqMyP/L2u71////m8H////6/+b9//j/2wBDASstLTw1PHZBQXb4pYyl+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj/wAARCAAIAAwDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAP/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAwT/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCICsL/2Q==',
    progressive: '/9j/2wBDACgcHiMeGSgjISMtKygwPGRBPDc3PHtYXUlkkYCZlo+AjIqgtObDoKrarYqMyP/L2u71////m8H////6/+b9//j/2wBDASstLTw1PHZBQXb4pYyl+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj/wgARCAAIAAwDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAL/xAAVAQEBAAAAAAAAAAAAAAAAAAACA//aAAwDAQACEAMQAAABgVH/xAAUEAEAAAAAAAAAAAAAAAAAAAAQ/9oACAEBAAEFAj//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/AX//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/AX//xAAUEAEAAAAAAAAAAAAAAAAAAAAQ/9oACAEBAAY/Aj//xAAUEAEAAAAAAAAAAAAAAAAAAAAQ/9oACAEBAAE/IT//2gAMAwEAAgADAAAAEAv/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/EH//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/EH//xAAUEAEAAAAAAAAAAAAAAAAAAAAQ/9oACAEBAAE/ED//2Q==',
    png: 'iVBORw0KGgoAAAANSUhEUgAAAAwAAAAICAIAAABChommAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVR4nGMwTjtDEDGMKgIAMcuF4QPmHv0AAAAASUVORK5CYII=',
    webp: 'UklGRjIAAABXRUJQVlA4ICYAAABwAQCdASoMAAgABUB8JaACdAFAAAD+3hJ9tvqT8q805ZnCvpAAAA==',
    lossless: 'UklGRh4AAABXRUJQVlA4TBEAAAAvC8ABAAdQs86Uuf+BiOh/AAA=',
    alpha: 'UklGRkgAAABXRUJQVlA4WAoAAAAQAAAACwAABwAAQUxQSAoAAAABB1DAiAhERP8DVlA4IBgAAAAwAQCdASoMAAgABUB8JaQAA3AA/vDUoAA=',
};
const bytes = (name: keyof typeof FILES) => new Uint8Array(Buffer.from(FILES[name], 'base64'));
const ascii = (text: string) => new Uint8Array(Buffer.from(text, 'latin1'));
const names = Object.keys(FILES) as (keyof typeof FILES)[];
const reason = (file: Uint8Array) => {
    try { return checkPicture(file); } catch (err) { return (err as { reason: string }).reason; }
};

it.each(names)('%s is accepted', name => {
    const type = name === 'png' ? 'image/png' : /jpeg|progressive/.test(name) ? 'image/jpeg' : 'image/webp';
    expect(checkPicture(bytes(name))).toBe(type);
});

it.each([
    ['a PDF', '%PDF-1.7\n1 0 obj'], ['a GIF', 'GIF89a\x01\x00\x01\x00'], ['text', 'holiday photo'],
    ['an SVG', '<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'], ['a sound in the same container as WebP', 'RIFF\x24\x00\x00\x00WAVEfmt '],
])('%s is refused, whatever its name says', (_what, content) => {
    expect(pictureType(ascii(content))).toBeNull();
    expect(() => checkPicture(ascii(content))).toThrow("That file type won't work. Use a JPG, PNG or WebP.");
});

it('an empty file is refused as damaged', () => {
    expect(() => checkPicture(new Uint8Array())).toThrow("That picture couldn't be opened. It may be damaged.");
});

it.each(names)('%s cut off anywhere is refused', name => {
    const file = bytes(name);
    for (let length = 1; length < file.length - 1; length++) {
        expect(['damaged', 'type']).toContain(reason(file.slice(0, length)));
    }
    expect(reason(file.slice(0, file.length / 2))).toBe('damaged');
});

it('the end of a preview inside a photo does not count as the end of the photo', () => {
    const file = bytes('jpeg');
    const preview = new Uint8Array([0xff, 0xe1, 0x00, 0x04, 0xff, 0xd9]);
    const photo = new Uint8Array([...file.slice(0, 2), ...preview, ...file.slice(2)]);
    expect(reason(photo)).toBe('image/jpeg');
    expect(reason(photo.slice(0, -10))).toBe('damaged');
});

it('more than 15 MB is refused', () => {
    expect(() => checkPicture(new Uint8Array(15 * 1024 * 1024 + 1))).toThrow('That picture is over 15 MB.');
});

it('more than 50 megapixels is refused from the header', () => {
    const file = bytes('png');
    const view = new DataView(file.buffer);
    view.setUint32(16, 10_000);
    view.setUint32(20, 5_001);
    expect(reason(file)).toBe('pixels');
    view.setUint32(20, 5_000);
    expect(reason(file)).toBe('image/png');
});

it('is made smaller, never larger', () => {
    expect(fitPicture(4032, 3024)).toEqual({ width: 1920, height: 1440 });
    expect(fitPicture(1000, 8000)).toEqual({ width: 240, height: 1920 });
    expect(fitPicture(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitPicture(10_000, 1)).toEqual({ width: 1920, height: 1 });
});
