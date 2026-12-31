/** Prompt 106: "Another time" goes once the block is somewhere else. */
import { oldButtons } from '../old-buttons';

const another = (block_id: string, token?: string) => [{ another: { request: { block_id }, token } }];
const moved = (id: string, block: string, undoToken: string | null = id, options: any = another(block)) => ({ id, options, undoToken, changed: [block] });
const old = (...messages: any[]) => [...oldButtons(messages)].sort();

it('only the newest answer about a block keeps it', () => {
    expect(old(moved('a', 'gym'))).toEqual([]);
    expect(old(moved('a', 'gym'), { id: 'x', changed: [] }, moved('b', 'read'))).toEqual([]);
    expect(old(moved('a', 'gym'), moved('b', 'gym', 'b', null))).toEqual(['a']);
    expect(old(moved('a', 'gym', null), moved('b', 'gym', null), moved('c', 'read'), moved('d', 'gym'))).toEqual(['a', 'b']);
});
it('an undone change has none, and the older one does not come back', () => {
    expect(old(moved('a', 'gym', null))).toEqual(['a']);
    expect(old(moved('a', 'gym'), moved('b', 'gym', null))).toEqual(['a', 'b']);
});
it('an offer goes when the block was moved after it, and "should I put it back?" when it was', () => {
    const offer = { id: 'o', options: another('gym'), changed: [] };
    expect(old(moved('a', 'gym', null, null), offer)).toEqual([]);
    expect(old(offer, moved('b', 'gym'))).toEqual(['o']);
    const back = { id: 'q', options: another('gym', 'a') };
    expect(old(moved('a', 'gym', 'a', null), back)).toEqual([]);
    expect(old(moved('a', 'gym', null, null), back)).toEqual(['q']);
});
it('a chat kept from before this does not break', () => {
    expect(old({ id: 'a', options: another('gym') }, { id: 'b' }, { id: 'c', options: [{ another: true }] })).toEqual([]);
});
