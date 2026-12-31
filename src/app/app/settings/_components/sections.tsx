'use client';

import { leaveFor } from '@/hooks/use-account-watch';
import { forgetLooks } from '@/hooks/use-chat-picture';
import { useMounted } from '@/hooks/use-mounted';
import { useState, useEffect, type ComponentProps } from 'react';
import Link from 'next/link';
import { User, LogOut, Trash2, AlertTriangle, Shield, ChevronRight, Calendar, Download, Bell, Moon, Sun, Monitor, Lock, Palette } from 'lucide-react';
import { useTheme } from '@/components/theme-provider';
import { createClient } from '@/lib/supabase/client';
import { apiClient } from '@/lib/api-client';
import { toast } from 'sonner';
import CoreConstraints from './core-constraints';
import AIControls from './ai-controls';
import CommitmentsManager, { STAND_IN_COMMITMENTS } from './commitments-manager';
import BodyDiet from './body-diet';
import WorkPreferences from './work-preferences';
import { useCoachName } from '@/hooks/use-coach-name';
import { useUserStore } from '@/stores';
import { ProfilePreferences } from '@/lib/types/settings';
import { shownPreferences } from '@/lib/shown-preferences';
import { HoldButton } from '@/components/ui/hold-button';
import { Switch } from '@/components/ui/switch';
import { downloadExport } from '@/lib/download-export';
import { ensurePushSubscription, removePushSubscription } from '@/hooks/use-notifications';
import { dispatchAppEvent } from '@/lib/events';
import { BusyLabel } from '@/components/ui/busy-label';
import { Blank } from '@/components/ui/skeleton';

interface SectionsProps {
    profile: any;
    preferences: ProfilePreferences | null;
    commitments: ComponentProps<typeof CommitmentsManager>;
    onChange: (patch: Partial<ProfilePreferences>) => void;
    onNotificationsChange: (enabled: boolean) => Promise<void>;
    onSignOut: () => void;
    isSigningOut: boolean;
}

/**
 * Two equal columns, balanced by measured section height. On mobile they stack in DOM order, so the
 * left column holds the start of the reading order (account, then core scheduling) and the right
 * column continues it, ending on Danger Zone.
 */
export function Sections({ profile, preferences: saved, commitments, onChange, onNotificationsChange, onSignOut, isSigningOut }: SectionsProps) {
    const preferences = saved && shownPreferences(saved, profile);
    return (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 max-md:gap-6">
            {/* Left Column: Account, Display, Privacy, Core Constraints */}
            <div className="lg:col-span-6 flex flex-col gap-8 max-md:gap-6">
                <AccountSection
                    profile={profile}
                    onSignOut={onSignOut}
                    isSigningOut={isSigningOut}
                />
                <AccessibilitySection />
                <DataPrivacySection
                    notificationsEnabled={preferences?.notifications_enabled ?? false}
                    onNotificationsEnabledChange={onNotificationsChange}
                />
                {preferences && (
                    <CoreConstraints preferences={preferences} savedMeals={saved.meal_windows} onChange={onChange} />
                )}
            </div>

            {/* Right Column: Body, Work, Commitments, AI, Danger */}
            <div className="lg:col-span-6 flex flex-col gap-8 max-md:gap-6">
                {preferences && (
                    <>
                        <BodyDiet preferences={preferences} onChange={onChange} />
                        <WorkPreferences preferences={preferences} onChange={onChange} />
                        <div className="border border-[var(--glass-border)] bg-[var(--glass-bg)] p-6 max-md:p-3.5 rounded-2xl">
                            <CommitmentsManager {...commitments} />
                        </div>
                        <AIControls preferences={preferences} onChange={onChange} />
                    </>
                )}
                <DangerZone />
            </div>
        </div>
    );
}

const nothing = async () => {};
/** Nobody sees these: only their shape. */
const STAND_IN = { sleep_start: '23:00', wake_time: '07:00', meal_windows: {}, preferred_windows: {}, meals_per_day: 3, buffer_min: 10, wind_down_min: 30 } as ProfilePreferences;

export const SettingsSkeleton = () => (
    <Blank>
        <Sections
            profile={{ full_name: 'Someone', email: 'someone@example.com', created_at: '2026-01-05' }}
            preferences={STAND_IN}
            commitments={{ commitments: STAND_IN_COMMITMENTS, hasFailed: false, loadCommitments: nothing }}
            onChange={nothing}
            onNotificationsChange={nothing}
            onSignOut={nothing}
            isSigningOut={false}
        />
    </Blank>
);

// ── Account Section ────────────────────────────────────────────────

function AccountSection({
    profile,
    onSignOut,
    isSigningOut,
}: {
    profile: any;
    onSignOut: () => void;
    isSigningOut: boolean;
}) {
    const coachName = useCoachName();
    const displayName = profile?.full_name || profile?.display_name || profile?.first_name
        || profile?.email?.split('@')[0] || 'User';
    const email = profile?.email || '—';
    const joined = profile?.created_at
        ? new Date(profile.created_at).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
        : '—';

    return (
        <div className="space-y-5 max-md:space-y-2.5">
            <div>
                <h2 className="text-lg font-semibold text-[var(--text-primary)]">Account</h2>
                <p className="text-sm max-md:text-xs text-[var(--text-tertiary)] mt-0.5 max-md:mt-0">Your profile and session</p>
            </div>

            {/* Profile card */}
            <div className="p-5 max-md:p-3.5 rounded-2xl bg-[var(--glass-bg)] border border-[var(--glass-border)]">
                <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[var(--color-mind)]/20 to-[var(--color-primary)]/20
                        flex items-center justify-center border border-[var(--glass-border)] text-lg font-bold text-[var(--text-primary)]">
                        {displayName.charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                        <p className="text-base font-semibold text-[var(--text-primary)] truncate">{displayName}</p>
                        <p className="text-sm text-[var(--text-secondary)] truncate">{email}</p>
                        <p className="text-xs text-[var(--text-tertiary)] mt-0.5">Member since {joined}</p>
                    </div>
                </div>
            </div>

            {/* App info */}
            <div className="rounded-2xl bg-[var(--glass-bg)] border border-[var(--glass-border)] divide-y divide-[var(--glass-border)]">
                <InfoRow label="Version" value="v2.0.0" />
                <InfoRow label="Plan" value="Beta (Free)" />
                <InfoRow label="Coach" value={coachName} />
                <InfoRow label="Data" value="Encrypted in transit and at rest" icon={<Shield className="w-3 h-3 text-[var(--color-success)]" />} />
            </div>

            {/* Set Password (for Google-only users) */}
            {profile?.providers && !profile.providers.includes('email') && (
                <Link
                    href="/set-password?next=/app/settings"
                    className="flex items-center justify-between p-4 rounded-2xl bg-[var(--color-primary)]/5 border border-[var(--color-primary)]/20 hover:bg-[var(--color-primary)]/10 transition-all group"
                >
                    <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-[var(--color-primary)]/10 flex items-center justify-center">
                            <Lock className="w-4 h-4 text-[var(--color-primary)]" />
                        </div>
                        <div>
                            <p className="text-sm font-semibold text-[var(--text-primary)]">Set Password</p>
                            <p className="text-xs text-[var(--text-tertiary)]">Enable login with email & password</p>
                        </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[var(--text-tertiary)] group-hover:text-[var(--text-primary)] transition-colors" />
                </Link>
            )}

            {/* Sign out */}
            <button
                onClick={onSignOut}
                disabled={isSigningOut}
                className="flex items-center justify-center gap-2 w-full py-3 rounded-xl text-sm font-semibold
                    text-[var(--color-error)] bg-[var(--color-error)]/5 border border-[var(--color-error)]/15
                    hover:bg-[var(--color-error)]/10 disabled:opacity-50 transition-all"
            >
                <BusyLabel isBusy={isSigningOut} busy="Signing out…"><LogOut className="w-4 h-4" /> Sign Out</BusyLabel>
            </button>
        </div>
    );
}

function InfoRow({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
    return (
        <div className="flex items-center justify-between px-5 py-3.5 max-md:px-3.5 max-md:py-2.5">
            <span className="text-sm text-[var(--text-tertiary)]">{label}</span>
            <div className="flex items-center gap-1.5">
                {icon}
                <span className="text-sm text-[var(--text-secondary)] font-medium">{value}</span>
            </div>
        </div>
    );
}

// ── Accessibility & Display Section ────────────────────────────────

function AccessibilitySection() {
    const { theme, setTheme } = useTheme();
    const mounted = useMounted();

    if (!mounted) return null;

    return (
        <div className="space-y-5 max-md:space-y-2.5">
            <div>
                <h2 className="text-lg font-semibold text-[var(--text-primary)]">Accessibility & Display</h2>
                <p className="text-sm max-md:text-xs text-[var(--text-tertiary)] mt-0.5 max-md:mt-0">Customize your visual experience.</p>
            </div>

            <div className="rounded-2xl bg-[var(--glass-bg)] border border-[var(--glass-border)] divide-y divide-[var(--glass-border)]">
                {/* Theme Toggle */}
                <div className="flex flex-col px-5 py-4 max-md:px-3.5 max-md:py-3 gap-3">
                    <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-[var(--color-primary)]/10 flex items-center justify-center">
                            {theme === 'dark' ? <Moon className="w-4 h-4 text-[var(--color-primary)]" /> : theme === 'light' ? <Sun className="w-4 h-4 text-[var(--color-primary)]" /> : <Monitor className="w-4 h-4 text-[var(--color-primary)]" />}
                        </div>
                        <div>
                            <p className="text-sm font-medium text-[var(--text-primary)]">Appearance</p>
                            <p className="text-xs text-[var(--text-tertiary)]">Select your preferred theme</p>
                        </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 mt-2 max-md:mt-0">
                        <button
                            onClick={e => setTheme('light', e.currentTarget)}
                            className={`flex flex-col items-center gap-2 py-3 max-md:flex-row max-md:justify-center max-md:gap-1.5 max-md:py-2.5 rounded-xl border transition-all ${theme === 'light' ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/5 text-[var(--color-primary)]' : 'border-[var(--glass-border)] text-[var(--text-secondary)] hover:bg-[var(--glass-bg-hover)]'}`}
                        >
                            <Sun className="w-5 h-5" />
                            <span className="text-xs font-semibold">Light</span>
                        </button>
                        <button
                            onClick={e => setTheme('dark', e.currentTarget)}
                            className={`flex flex-col items-center gap-2 py-3 max-md:flex-row max-md:justify-center max-md:gap-1.5 max-md:py-2.5 rounded-xl border transition-all ${theme === 'dark' ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/5 text-[var(--color-primary)]' : 'border-[var(--glass-border)] text-[var(--text-secondary)] hover:bg-[var(--glass-bg-hover)]'}`}
                        >
                            <Moon className="w-5 h-5" />
                            <span className="text-xs font-semibold">Dark</span>
                        </button>
                        <button
                            onClick={e => setTheme('system', e.currentTarget)}
                            className={`flex flex-col items-center gap-2 py-3 max-md:flex-row max-md:justify-center max-md:gap-1.5 max-md:py-2.5 rounded-xl border transition-all ${theme === 'system' ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/5 text-[var(--color-primary)]' : 'border-[var(--glass-border)] text-[var(--text-secondary)] hover:bg-[var(--glass-bg-hover)]'}`}
                        >
                            <Monitor className="w-5 h-5" />
                            <span className="text-xs font-semibold">System</span>
                        </button>
                    </div>
                </div>

                <Link href="/app/coach?panel=theme" className="flex items-center gap-3 px-5 py-4 max-md:px-3.5 max-md:py-3 hover:bg-[var(--glass-bg-hover)] transition-colors">
                    <div className="w-9 h-9 rounded-xl bg-[var(--color-primary)]/10 flex items-center justify-center">
                        <Palette className="w-4 h-4 text-[var(--color-primary)]" />
                    </div>
                    <div className="flex-1">
                        <p className="text-sm font-medium text-[var(--text-primary)]">Chat theme</p>
                        <p className="text-xs text-[var(--text-tertiary)]">Bubble colours and background, chosen in the coach</p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[var(--text-tertiary)]" aria-hidden="true" />
                </Link>
                <Link href="/app/calendar?panel=theme" className="flex items-center gap-3 px-5 py-4 max-md:px-3.5 max-md:py-3 rounded-b-2xl hover:bg-[var(--glass-bg-hover)] transition-colors">
                    <div className="w-9 h-9 rounded-xl bg-[var(--color-primary)]/10 flex items-center justify-center">
                        <Calendar className="w-4 h-4 text-[var(--color-primary)]" />
                    </div>
                    <div className="flex-1">
                        <p className="text-sm font-medium text-[var(--text-primary)]">Calendar theme</p>
                        <p className="text-xs text-[var(--text-tertiary)]">Colours and background, chosen in the calendar</p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[var(--text-tertiary)]" aria-hidden="true" />
                </Link>
            </div>
        </div>
    );
}

// ── Danger Zone ────────────────────────────────────────────────────

function DangerZone() {
    const handleClearSchedule = async () => {
        try {
            await apiClient.post('/api/settings/update', { reset_schedule: true });
            toast.success('Schedule cleared. Regenerate it from the Calendar.');
            if (typeof window !== 'undefined') {
                dispatchAppEvent({ type: 'calendar-refresh' });
            }
        } catch {
            toast.error('Failed to clear schedule');
        }
        return false;
    };

    const handleDeleteAccount = async () => {
        try {
            const { data } = await createClient().auth.getSession();
            await apiClient.post('/api/auth/delete-account', { confirm: 'delete' });
            if (data.session) await forgetLooks(data.session.user.id);

            toast.success('Account deleted. Goodbye!');
            // Sign out client and redirect
            const supabase = createClient();
            await supabase.auth.signOut();
            useUserStore.getState().setProfile(null);
            leaveFor('/login');
            return true;
        } catch (err: any) {
            toast.error(err.message || 'Failed to delete account');
            return false;
        }
    };

    return (
        <div className="space-y-5 max-md:space-y-2.5">
            <div className="pt-8 max-md:pt-0">
                <h2 className="text-lg font-semibold text-[var(--color-error)]">Danger Zone</h2>
                <p className="text-sm max-md:text-xs text-[var(--text-tertiary)] mt-0.5 max-md:mt-0">Irreversible actions — proceed carefully.</p>
            </div>

            {/* Clear Schedule */}
            <div className="p-5 max-md:p-3.5 rounded-2xl bg-[var(--color-error)]/[0.03] border border-[var(--color-error)]/15 space-y-3">
                <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[var(--color-error)]/10 flex items-center justify-center flex-shrink-0">
                        <Trash2 className="w-4 h-4 text-[var(--color-error)]" />
                    </div>
                    <div>
                        <h3 className="text-sm font-semibold text-[var(--text-primary)]">Clear Schedule</h3>
                        <p className="text-xs text-[var(--text-tertiary)] mt-0.5">
                            Clears today&apos;s remaining blocks and everything after. Past weeks are kept.
                        </p>
                    </div>
                </div>

                <HoldButton label="Hold to clear schedule" busyLabel="Clearing…" holdMs={1800} onHeld={handleClearSchedule} />
            </div>

            {/* Delete Account */}
            <div className="p-5 max-md:p-3.5 rounded-2xl bg-[var(--color-error)]/[0.03] border border-[var(--color-error)]/15 space-y-3">
                <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[var(--color-error)]/10 flex items-center justify-center flex-shrink-0">
                        <AlertTriangle className="w-4 h-4 text-[var(--color-error)]" />
                    </div>
                    <div>
                        <h3 className="text-sm font-semibold text-[var(--text-primary)]">Delete Account</h3>
                        <p className="text-xs text-[var(--text-tertiary)] mt-0.5">
                            Permanently deletes your account, all schedule blocks, goals, conversations, AI memory, and all associated data. This cannot be undone.
                        </p>
                    </div>
                </div>

                <HoldButton label="Hold to delete account" busyLabel="Deleting…" holdMs={3000} onHeld={handleDeleteAccount} />
            </div>
        </div>
    );
}

// ── Data & Privacy Section ────────────────────────────────────────

function DataPrivacySection({
    notificationsEnabled,
    onNotificationsEnabledChange,
}: {
    notificationsEnabled: boolean;
    onNotificationsEnabledChange: (enabled: boolean) => Promise<void>;
}) {
    const [isExporting, setIsExporting] = useState(false);
    const [notifPermission, setNotifPermission] = useState<string>('default');
    const [notifSupported, setNotifSupported] = useState(false);
    const [isTogglingNotif, setIsTogglingNotif] = useState(false);

    useEffect(() => {
        if (typeof window !== 'undefined' && 'Notification' in window) {
            setNotifSupported(true);
            setNotifPermission(Notification.permission);
        }
    }, []);

    const handleExport = async () => {
        setIsExporting(true);
        try {
            await downloadExport();
            toast.success('Your data is saved as a file');
        } catch (err) {
            toast.error(err instanceof Error && err.message ? err.message : 'Your data could not be downloaded. Try again.');
        } finally {
            setIsExporting(false);
        }
    };

    // Permission is a prerequisite; `notifications_enabled` is the app-level switch.
    const notifChecked = notifPermission === 'granted' && notificationsEnabled;

    const handleNotifToggle = async (next: boolean) => {
        if (notifPermission === 'denied' || isTogglingNotif) return;

        // Turning off never touches browser permission — it must be instant.
        if (!next || notifPermission === 'granted') {
            setIsTogglingNotif(true);
            await onNotificationsEnabledChange(next);
            // Keep the push registry in step: off drops this device's endpoint,
            // on re-registers it (permission is already granted here).
            if (next) await ensurePushSubscription();
            else await removePushSubscription();
            setIsTogglingNotif(false);
            return;
        }

        // permission === 'default': the request must stay inside the user gesture (iOS),
        // so it runs before any other await.
        let result: NotificationPermission;
        try {
            result = await Notification.requestPermission();
        } catch {
            toast.error('Failed to request notification permission');
            return;
        }
        setNotifPermission(result);
        if (result !== 'granted') {
            toast.info('Notifications were not enabled.');
            return;
        }

        setIsTogglingNotif(true);
        try {
            if ('serviceWorker' in navigator) {
                await navigator.serviceWorker.register('/sw.js');
            }
        } catch {
            /* notifications still work locally without the SW registration */
        }
        await onNotificationsEnabledChange(true);
        await ensurePushSubscription();
        setIsTogglingNotif(false);
        toast.success('Notifications enabled! You\'ll be alerted when blocks start.');
    };

    return (
        <div className="space-y-5 max-md:space-y-2.5">
            <div>
                <h2 className="text-lg font-semibold text-[var(--text-primary)]">Data & Privacy</h2>
                <p className="text-sm max-md:text-xs text-[var(--text-tertiary)] mt-0.5 max-md:mt-0">Your data, your control.</p>
            </div>

            <div className="rounded-2xl bg-[var(--glass-bg)] border border-[var(--glass-border)] divide-y divide-[var(--glass-border)]">
                {/* Notifications */}
                {notifSupported && (
                    <div className="flex items-center justify-between gap-3 px-5 py-4 max-md:px-3.5 max-md:py-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-xl bg-purple-500/10 flex items-center justify-center shrink-0">
                                <Bell className="w-4 h-4 text-purple-400" />
                            </div>
                            <div className="min-w-0">
                                <p className="text-sm font-medium text-[var(--text-primary)]">Notifications</p>
                                <p className="text-xs text-[var(--text-tertiary)]">Get notified before schedule blocks start</p>
                                {notifPermission === 'denied' && (
                                    <p className="text-xs text-[var(--text-secondary)] mt-1">Blocked in your browser settings</p>
                                )}
                            </div>
                        </div>
                        <Switch
                            aria-label="Notifications"
                            checked={notifChecked}
                            disabled={notifPermission === 'denied' || isTogglingNotif}
                            onCheckedChange={handleNotifToggle}
                            className="shrink-0"
                        />
                    </div>
                )}

                {/* Export Data */}
                <div className="flex items-center justify-between px-5 py-4 max-md:px-3.5 max-md:py-3">
                    <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-blue-500/10 flex items-center justify-center">
                            <Download className="w-4 h-4 text-blue-400" />
                        </div>
                        <div>
                            <p className="text-sm font-medium text-[var(--text-primary)]">Export My Data</p>
                            <p className="text-xs text-[var(--text-tertiary)]">Download all your data as JSON</p>
                        </div>
                    </div>
                    <button
                        onClick={handleExport}
                        disabled={isExporting}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-500/15 text-blue-800 dark:text-blue-400
                            hover:bg-blue-500/25 disabled:opacity-50 transition-all flex items-center gap-1.5"
                    >
                        <BusyLabel isBusy={isExporting} busy="Starting…"><Download className="w-3 h-3" /> Download</BusyLabel>
                    </button>
                </div>
            </div>
        </div>
    );
}
