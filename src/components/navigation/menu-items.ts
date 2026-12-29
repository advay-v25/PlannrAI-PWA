import { Activity, Brain, Calendar, ChartColumn, Compass, LayoutDashboard, Target, User, type LucideIcon } from 'lucide-react';
import { isReviewPage } from '@/components/daily-review/review-tabs';
import { copyOf, type PageCopy } from '@/lib/page-copies';

/** The sidebar on a computer, the bar at the bottom of Home on a phone, and the menu on its other pages. */
export type MenuPlace = 'sidebar' | 'bar' | 'menu';

export interface MenuItem {
    href: string;
    icon: LucideIcon;
    label: string;
}

const REVIEW = '/app/daily-review';

/** Every page there is a way to. An item is only in the places it has a name for. */
const ITEMS: { href: string; icon: LucideIcon; names: Partial<Record<MenuPlace, string>> }[] = [
    { href: '/app', icon: LayoutDashboard, names: { sidebar: 'Home', bar: 'Home', menu: 'Home' } },
    { href: '/app/tasks', icon: Brain, names: { sidebar: 'Mindspace', bar: 'Mindspace', menu: 'Mindspace' } },
    { href: '/app/calendar', icon: Calendar, names: { sidebar: 'Calendar', bar: 'Calendar', menu: 'Calendar' } },
    { href: '/app/goals', icon: Target, names: { sidebar: 'Goals', bar: 'Goals', menu: 'Goals' } },
    { href: '/app/coach', icon: Compass, names: { sidebar: 'Coach Hub', bar: 'Coach', menu: 'Coach Hub' } },
    // Two pages, but one item where there is little room
    { href: REVIEW, icon: Activity, names: { sidebar: 'Review', bar: 'Review', menu: 'Daily review' } },
    { href: '/app/weekly-review', icon: ChartColumn, names: { menu: 'Weekly review' } },
    // The sidebar shows it with your name, at the bottom
    { href: '/app/settings', icon: User, names: { bar: 'Settings', menu: 'Settings' } },
];

const itemsIn = (place: MenuPlace): MenuItem[] =>
    ITEMS.flatMap(({ href, icon, names }) => (names[place] ? [{ href, icon, label: names[place] }] : []));

export const MENU_ITEMS: Record<MenuPlace, MenuItem[]> = { sidebar: itemsIn('sidebar'), bar: itemsIn('bar'), menu: itemsIn('menu') };

/** What a computer shows a preview of: the words in the sidebar, and Settings under them. */
export const PREVIEWED: MenuItem[] = [...MENU_ITEMS.sidebar, ...MENU_ITEMS.menu.filter(item => item.href === '/app/settings')];

/** Is this the page that is open? In the menu a goal's own page is under Goals. */
export function isOpenItem({ href }: MenuItem, pathname: string | null, place: MenuPlace): boolean {
    if (place !== 'menu') return pathname === href || (href === REVIEW && isReviewPage(pathname));
    return pathname === href || (href !== '/app' && !!pathname?.startsWith(`${href}/`));
}

/** What the preview of a page shows: how it was left, or its outline. Nothing for the page that is open. */
export function previewOf(href: string, pathname: string | null, day: string, look: string): PageCopy | 'outline' | null {
    const item = PREVIEWED.find(i => i.href === href);
    if (!item || isOpenItem(item, pathname, 'sidebar')) return null;
    return copyOf(href, day, look) ?? 'outline';
}

/** The review of yesterday can be waiting. */
export const isDailyReview = ({ href }: MenuItem) => href === REVIEW;
