// Removed @ts-nocheck
'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { User, Sparkles, ChevronLeft, ChevronRight } from 'lucide-react';
import Image from 'next/image';
import { cn } from '@/lib/utils';
import { useUserStore } from '@/stores';
import { createClient } from '@/lib/supabase/client';
import { QuickCaptureFAB } from '@/components/home/quick-capture-fab';
import { ErrorBoundary } from '@/components/error-boundary';
import { ConfirmHost } from '@/components/ui/confirm-dialog';
import { RealtimeSync } from '@/components/realtime-sync';
import { isDailyReview, isOpenItem, MENU_ITEMS } from '@/components/navigation/menu-items';
import { MenuLink, useChosenPage } from '@/components/navigation/menu-link';
import { PhoneBar } from '@/components/navigation/phone-bar';
import { PhoneMenu } from '@/components/navigation/phone-menu';
import { SidebarNav } from '@/components/navigation/sidebar-nav';
import { ReviewPrompts } from '@/components/daily-review/review-prompts';
import { useAboveKeyboard } from '@/hooks/use-above-keyboard';
import { useDailyReview } from '@/hooks/use-daily-review';
import { useIsPhone } from '@/hooks/use-is-phone';
import { usePageScroll } from '@/hooks/use-page-scroll';
import { useHasMouse } from '@/hooks/use-has-mouse';
import { enterApp } from '@/lib/logo-journey';
import { PRO_ENABLED } from '@/lib/featureFlags';

/** Only for a computer, so a phone does not load it. If it does not come there are no previews, and that is all. */
const MenuPreview = dynamic(() => import('@/components/navigation/menu-preview').then(m => m.MenuPreview, () => () => null), { ssr: false });

export default function AppLayout({ children }: { children: React.ReactNode }) {
    const pathname = usePathname();
    // State hydration and realtime subscriptions are handled by <RealtimeSync />
    const { profile } = useUserStore();
    const displayName = profile?.full_name?.split(' ')[0] || profile?.full_name || 'User';

    const dailyReview = useDailyReview();
    useEffect(enterApp, []);

    const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const chosenPage = useChosenPage(pathname);
    const isPhone = useIsPhone();
    const hasPreviews = useHasMouse();
    const sidebar = useRef<HTMLElement>(null);
    // The menu is only there on a phone, and belongs to the page it was opened on. Left open after a
    // turn on its side or "back", it would keep the page behind it out of reach.
    const [menuPage, setMenuPage] = useState(pathname);
    if (menuPage !== pathname || (isMenuOpen && !isPhone)) {
        setMenuPage(pathname);
        setIsMenuOpen(false);
    }

    const isHome = pathname === '/app';
    const isCoach = pathname === '/app/coach';
    const [backdrop, setBackdrop] = useState<HTMLElement | null>(null);
    // These go down to the edge of the screen themselves, under the line at the bottom of an iPhone
    const fillsScreen = isCoach || pathname === '/app/calendar' || pathname === '/app/tasks';

    /** On a phone these scroll the document and not a box in it. The others need their own: for dragging, for the keyboard, or to go sideways. */
    const isLong = isHome || /^\/app\/(goals|daily-review|weekly-review|settings)(\/|$)/.test(pathname);
    usePageScroll(pathname);

    // An iPhone lays the keyboard over the page. Where the page is a field with a list, it ends above it instead.
    // The coach does so on a phone on its side too. The notes have no room left there, and Safari moves the page itself.
    const keyboard = useAboveKeyboard();
    const aboveKeyboard = (isCoach || (isPhone && pathname === '/app/tasks')) ? keyboard : undefined;
    // On a phone the coach goes on behind it, and lifts what is in it by itself
    const goesBehind = isPhone && isCoach;

    return (
        <ErrorBoundary>
            <div ref={setBackdrop} aria-hidden="true" className="md:hidden" />
            <div
                className={cn('app-frame flex w-full overflow-hidden text-[var(--text-primary)]', aboveKeyboard ? 'fixed inset-x-0' : 'h-visible', isLong && 'is-long')}
                style={aboveKeyboard && {
                    top: aboveKeyboard.top,
                    bottom: goesBehind ? 0 : aboveKeyboard.bottom,
                    '--page-top': `${aboveKeyboard.top}px`,
                    ...(!goesBehind && { '--safe-bottom': '0px' }),
                } as CSSProperties}
            >
                <RealtimeSync />
            <PhoneMenu pathname={pathname} isOpen={isMenuOpen} onToggle={setIsMenuOpen} isReviewWaiting={dailyReview.isWaiting} />
            {/* A review that is due is the first thing seen, on every /app route.
                A dismissible prompt, never a redirect. */}
            <div inert={isMenuOpen}>
                <ReviewPrompts daily={dailyReview} />
            </div>

            {/* Desktop Sidebar */}
            <motion.aside
                ref={sidebar}
                initial={false}
                animate={{ 
                    width: isSidebarCollapsed ? 80 : 224,
                }}
                data-land
                className="hidden md:flex flex-col border-r border-[var(--glass-border)] bg-[var(--color-bg-secondary)]/30 backdrop-blur-xl z-30 relative overflow-visible"
            >
                {/* Collapse Toggle Button */}
                <button
                    onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
                    aria-label="Menu"
                    aria-expanded={!isSidebarCollapsed}
                    className="absolute -right-3 top-16 z-50 w-6 h-6 rounded-full bg-[var(--glass-bg)] border border-[var(--glass-border)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--glass-border-hover)] transition-all shadow-[var(--shadow-sm)]"
                >
                    {isSidebarCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
                </button>

                <div className="h-16 flex items-center justify-between px-6 border-b border-[var(--glass-border)] overflow-hidden">
                    <AnimatePresence mode="popLayout">
                        {!isSidebarCollapsed ? (
                            <motion.div 
                                initial={{ opacity: 0, x: -10 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: -10 }}
                                className="flex items-center gap-2 flex-shrink-0"
                            >
                                <Image src="/logo.png" alt="PlannrAI" width={28} height={28} className="rounded-lg shrink-0" />
                                <span className="font-bold text-lg tracking-tight bg-gradient-to-r from-[var(--text-primary)] to-[var(--text-secondary)] bg-clip-text text-transparent">
                                    PlannrAI
                                </span>
                            </motion.div>
                        ) : (
                            <motion.div 
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                className="flex-shrink-0"
                            >
                                <Image src="/logo.png" alt="PlannrAI" width={28} height={28} className="rounded-lg shrink-0" />
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>

                <SidebarNav pathname={pathname} page={chosenPage} isCollapsed={isSidebarCollapsed} hasPreviews={hasPreviews} />

                <div className="p-4 border-t border-[var(--glass-border)] flex flex-col gap-3 overflow-hidden">
                    {PRO_ENABLED && (
                        <Link
                            href="/app/pro"
                            title={isSidebarCollapsed ? "Upgrade to Pro" : undefined}
                            className={cn(
                                "flex items-center gap-3 px-4 py-3 rounded-xl bg-orange-500/10 border border-orange-500/20 hover:bg-orange-500/20 transition-all cursor-pointer group whitespace-nowrap shadow-[0_0_15px_rgba(249,115,22,0.1)]", 
                                isSidebarCollapsed && "justify-center px-0"
                            )}
                        >
                            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[var(--color-primary-fill)] to-[var(--color-primary-fill)] dark:from-orange-400 dark:to-orange-600 flex items-center justify-center group-hover:scale-110 transition-transform shadow-[0_0_10px_rgba(249,115,22,0.5)] flex-shrink-0">
                                <Sparkles className="w-4 h-4 text-white" />
                            </div>
                            {!isSidebarCollapsed && (
                                <div className="flex-1 min-w-0 flex flex-col justify-center">
                                    <p className="text-sm font-bold text-orange-400 group-hover:text-orange-300 transition-colors truncate flex items-center gap-2">
                                        Upgrade to Pro
                                    </p>
                                </div>
                            )}
                        </Link>
                    )}

                    <MenuLink
                        href="/app/settings"
                        page={chosenPage}
                        aria-label={isSidebarCollapsed ? "Settings" : undefined}
                        title={isSidebarCollapsed && (!hasPreviews || pathname === '/app/settings') ? "Settings" : undefined}
                        className={cn("flex items-center gap-3 px-4 py-3 rounded-xl bg-[var(--glass-bg)] border border-[var(--glass-border)] hover:bg-[var(--glass-bg-hover)] transition-all cursor-pointer group whitespace-nowrap", isSidebarCollapsed && "justify-center px-0")}
                    >
                        <div className="w-8 h-8 rounded-full bg-[var(--color-primary)]/10 flex items-center justify-center border border-[var(--color-primary)]/20 group-hover:border-[var(--color-primary)] transition-colors flex-shrink-0">
                            <User className="w-4 h-4 text-[var(--color-primary)]" />
                        </div>
                        {!isSidebarCollapsed && (
                            <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium truncate group-hover:text-[var(--color-primary)] transition-colors">{displayName}</p>
                                <p className="text-xs text-[var(--text-tertiary)] truncate">Settings</p>
                            </div>
                        )}
                    </MenuLink>
                </div>
            </motion.aside>
            {hasPreviews && <MenuPreview menu={sidebar} pathname={pathname} isFolded={isSidebarCollapsed} />}

            {/* Content Area */}
            <div className="page-area flex-1 relative min-w-0" inert={isMenuOpen}>
                {/* Main Content */}
                <main className="relative flex flex-col h-full overflow-hidden min-w-0 max-w-full">
                    <PhoneBar hasMenu={!isHome} hasOwnTitle={isCoach} backdrop={backdrop}>
                        {/* Scrollable Page Content */}
                        <div className={cn(
                            "page-scroll flex-1 overflow-y-auto overflow-x-clip scrollbar-thin scrollbar-track-transparent scrollbar-thumb-[var(--glass-border)]",
                            isHome ? "max-md:pb-(--home-bar-top)" : !fillsScreen && "max-md:pb-(--safe-bottom)"
                        )}>
                            {children}
                        </div>
                    </PhoneBar>

                    {/* The other pages have the menu */}
                    {isHome && (
                        <nav data-land aria-label="Pages" className="liquid-glass md:hidden fixed inset-x-3 bottom-(--home-bar-bottom) h-(--home-bar-height) max-w-md mx-auto rounded-[30px] flex items-center px-1.5 z-50">
                            {MENU_ITEMS.bar.map(item => {
                                const isActive = isOpenItem(item, pathname, 'bar');
                                const isWaiting = isDailyReview(item) && dailyReview.isWaiting;
                                return (
                                    <Link
                                        key={item.href}
                                        href={item.href}
                                        aria-current={isActive ? 'page' : undefined}
                                        className={cn(
                                            "flex-1 min-w-0 h-[46px] rounded-[20px] flex flex-col items-center justify-center gap-0.5 text-[0.5625rem] leading-none font-semibold tracking-tight",
                                            isActive ? "text-[var(--glass-accent)] bg-[var(--color-primary)]/15" : "text-[var(--glass-text)]"
                                        )}
                                    >
                                        <span className="relative">
                                            <item.icon className="w-[19px] h-[19px]" aria-hidden="true" />
                                            {isWaiting && <span aria-hidden="true" className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[var(--color-primary)] border-2 border-[var(--color-bg-primary)]" />}
                                        </span>
                                        {item.label}
                                        {isWaiting && <span className="sr-only">, yesterday&apos;s is ready</span>}
                                    </Link>
                                );
                            })}
                        </nav>
                    )}
                </main>
            </div>
            {isHome && <QuickCaptureFAB />}
            <ConfirmHost />
        </div>
        </ErrorBoundary>
    );
}
