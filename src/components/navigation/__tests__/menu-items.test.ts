import { isOpenItem, MENU_ITEMS, type MenuPlace } from '../menu-items';

const labels = (place: MenuPlace) => MENU_ITEMS[place].map(item => item.label);
const open = (place: MenuPlace, pathname: string) => MENU_ITEMS[place].filter(item => isOpenItem(item, pathname, place)).map(item => item.label);

describe('the items', () => {
    it('are one list, with both reviews in the menu only', () => {
        expect(labels('sidebar')).toEqual(['Home', 'Mindspace', 'Calendar', 'Goals', 'Coach Hub', 'Review']);
        expect(labels('bar')).toEqual(['Home', 'Mindspace', 'Calendar', 'Goals', 'Coach', 'Review', 'Settings']);
        expect(labels('menu')).toEqual(['Home', 'Mindspace', 'Calendar', 'Goals', 'Coach Hub', 'Daily review', 'Weekly review', 'Settings']);
    });
});

describe('the page that is open', () => {
    it.each<[MenuPlace, string, string[]]>([
        ['menu', '/app', ['Home']],
        ['menu', '/app/daily-review', ['Daily review']],
        ['menu', '/app/weekly-review', ['Weekly review']],
        ['menu', '/app/goals/123', ['Goals']],
        ['menu', '/app/history/2026-12-24', []],
        ['sidebar', '/app/weekly-review', ['Review']],
        ['sidebar', '/app/goals', ['Goals']],
    ])('in the %s, on %s', (place, pathname, expected) => {
        expect(open(place, pathname)).toEqual(expected);
    });
});
