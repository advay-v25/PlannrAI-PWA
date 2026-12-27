'use client';

import { leaveFor } from '@/hooks/use-account-watch';
import { forgetLooks } from '@/hooks/use-chat-picture';
import { useMounted } from '@/hooks/use-mounted';
import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import Link from 'next/link';
import {
    User, LogOut, Trash2, AlertTriangle, Loader2,
    Clock, Brain, Shield, Save, ChevronRight, Calendar, Download, Bell, Sparkles, Moon, Sun, Monitor, Type, Lock, Palette
} from 'lucide-react';
import { useTheme } from '@/components/theme-provider';
import { createClient } from '@/lib/supabase/client';
import { apiClient } from '@/lib/api-client';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import CoreConstraints from './_components/core-constraints';
import AIControls from './_components/ai-controls';
import CommitmentsManager from './_components/commitments-manager';
import BodyDiet from './_components/body-diet';
import WorkPreferences from './_components/work-preferences';
import { useCoachName } from '@/hooks/use-coach-name';
import { cleanCoachName } from '@/lib/coach/coach-name';
import { useUserStore } from '@/stores';
import { ProfilePreferences } from '@/lib/types/settings';
import { Switch } from '@/components/ui/switch';
import { writeNotificationsEnabled } from '@/components/home/notification-scheduler';
import { ensurePushSubscription, removePushSubscription } from '@/hooks/use-notifications';
import { dispatchAppEvent } from '@/lib/events';
import { UnifiedWorkspaceSkeleton } from '@/components/ui/skeletons/unified-workspace-skeleton';

// ── Section types ──────────────────────────────────────────────────

const SECTIONS = [
    { id: 'account', label: 'Account', icon: User },
    { id: 'schedule', label: 'Schedule', icon: Clock },
    { id: 'ai', label: 'AI Settings', icon: Brain },
    { id: 'commitments', label: 'Commitments', icon: Calendar },
    { id: 'danger', label: 'Danger Zone', icon: AlertTriangle },
] as const;

type SectionId = typeof SECTIONS[number]['id'];

// ── Main Page ──────────────────────────────────────────────────────

export default function SettingsPage() {
    const router = useRouter();
    const supabase = createClient();

    const [profile, setProfile] = useState<any>(null);
    const [preferences, setPreferences] = useState<ProfilePreferences | null>(null);
    const [unsavedChanges, setUnsavedChanges] = useState<Partial<ProfilePreferences>>({});
    const [loading, setLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [isSigningOut, setIsSigningOut] = useState(false);

    useEffect(() => {
        loadSettings();
    }, []);

    const loadSettings = async () => {
        setLoading(true);
        try {
            const res = await apiClient.get<{ profile: any; preferences: ProfilePreferences }>('/api/profile/me');
            setProfile(res.profile);
            setPreferences(res.preferences);
            // Keep the scheduler's local copy of the flag in sync with the server
            if (typeof res.preferences?.notifications_enabled === 'boolean') {
                writeNotificationsEnabled(res.preferences.notifications_enabled);
            }
        } catch (err) {
            toast.error('Failed to load settings');
        } finally {
            setLoading(false);
        }
    };

    const handleUpdate = (patch: Partial<ProfilePreferences>) => {
        setUnsavedChanges(prev => ({ ...prev, ...patch }));
        setPreferences(prev => prev ? { ...prev, ...patch } : null);
        
        // NEW: Handle energy mode quick-action toggles
        if ('low_energy_mode' in patch && patch.low_energy_mode === true) {
            // Reset toggle immediately (one-click action, not persistent state)
            setPreferences(prev => prev ? { ...prev, low_energy_mode: false } : null);
            setUnsavedChanges(prev => {
                const copy = { ...prev };
                delete copy.low_energy_mode;
                return copy;
            });
            // Navigate to Coach with contextual prompt
            router.push('/app/coach?mode=strategic&prompt=' + 
                encodeURIComponent('I\'m in low-energy mode. Help me reduce today\'s schedule and focus on essentials.'));
        }
        
        if ('overwhelm_mode' in patch && patch.overwhelm_mode === true) {
            // Reset toggle immediately
            setPreferences(prev => prev ? { ...prev, overwhelm_mode: false } : null);
            setUnsavedChanges(prev => {
                const copy = { ...prev };
                delete copy.overwhelm_mode;
                return copy;
            });
            // Navigate to Coach with contextual prompt
            router.push('/app/coach?mode=strategic&prompt=' + 
                encodeURIComponent('I\'m feeling overwhelmed. Help me handle or reschedule today\'s tasks.'));
        }
    };

    // Notifications save immediately rather than through the Save bar — turning them
    // off has to take effect the moment the user asks for it.
    const setNotificationsEnabled = async (enabled: boolean) => {
        const previous = preferences?.notifications_enabled ?? false;
        setPreferences(prev => (prev ? { ...prev, notifications_enabled: enabled } : prev));
        writeNotificationsEnabled(enabled);
        try {
            await apiClient.post('/api/settings/update', { notifications_enabled: enabled });
        } catch {
            setPreferences(prev => (prev ? { ...prev, notifications_enabled: previous } : prev));
            writeNotificationsEnabled(previous);
            toast.error('Failed to save notification preference');
        }
    };

    const hasInvalidName = !!unsavedChanges.coach_name?.trim() && !cleanCoachName(unsavedChanges.coach_name);

    const saveChanges = async () => {
        if (!Object.keys(unsavedChanges).length || hasInvalidName) return;
        setIsSaving(true);
        try {
            await apiClient.post('/api/settings/update', unsavedChanges);
            setUnsavedChanges({});
            toast.success('Settings saved');
            const { coach_name, ...others } = unsavedChanges;
            if (coach_name !== undefined) {
                // Everything showing the name reads this profile, so it changes without a reload
                const { profile: shared, updateProfile } = useUserStore.getState();
                const bioData = { ...((shared?.bio_data as Record<string, any> | null) || {}) };
                const name = cleanCoachName(coach_name);
                if (name) bioData.coach_name = name;
                else delete bioData.coach_name;
                updateProfile({ bio_data: bioData });
            }
            // The coach's name changes nothing on the calendar
            if (typeof window !== 'undefined' && Object.keys(others).length > 0) {
                dispatchAppEvent({ type: 'calendar-refresh' });
            }
        } catch {
            toast.error('Failed to save settings');
            loadSettings();
        } finally {
            setIsSaving(false);
        }
    };

    // ── Sign Out: use Supabase browser client directly ──
    const handleSignOut = async () => {
        setIsSigningOut(true);
        try {
            await apiClient.post('/api/auth/logout', {});
            await supabase.auth.signOut();
            useUserStore.getState().setProfile(null);
            leaveFor('/login');
        } catch (err) {
            toast.error('Failed to sign out');
            setIsSigningOut(false);
        }
    };

    if (loading) {
        return <UnifiedWorkspaceSkeleton />;
    }

    return (
        <div className="w-full min-h-full">
            <div className="max-w-6xl mx-auto py-8 max-md:px-3.5 max-md:pt-3 max-md:pb-20">
                <div className="mb-8 max-md:mb-3.5">
                    <h1 className="text-3xl font-bold tracking-tight max-md:leading-7 text-[var(--text-primary)]">Settings</h1>
                    <p className="text-[var(--text-tertiary)] mt-1 max-md:mt-0 max-md:text-xs">Manage your account, preferences, and AI engine.</p>
                </div>

                {/* Two equal columns, balanced by measured section height. On
                    mobile they stack in DOM order, so the left column holds the
                    start of the reading order (account, then core scheduling)
                    and the right column continues it, ending on Danger Zone. */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 max-md:gap-6">
                    {/* Left Column: Account, Display, Privacy, Core Constraints */}
                    <div className="lg:col-span-6 flex flex-col gap-8 max-md:gap-6">
                        <AccountSection
                            profile={profile}
                            onSignOut={handleSignOut}
                            isSigningOut={isSigningOut}
                        />
                        <AccessibilitySection />
                        <DataPrivacySection
                            notificationsEnabled={preferences?.notifications_enabled ?? false}
                            onNotificationsEnabledChange={setNotificationsEnabled}
                        />
                        {preferences && (
                            <CoreConstraints preferences={preferences} onChange={handleUpdate} />
                        )}
                    </div>

                    {/* Right Column: Body, Work, Commitments, AI, Danger */}
                    <div className="lg:col-span-6 flex flex-col gap-8 max-md:gap-6">
                        {preferences && (
                            <>
                                <BodyDiet preferences={preferences} onChange={handleUpdate} />
                                <WorkPreferences preferences={preferences} onChange={handleUpdate} />
                                <div className="border border-[var(--glass-border)] bg-[var(--glass-bg)] p-6 max-md:p-3.5 rounded-2xl">
                                    <CommitmentsManager />
                                </div>
                                <AIControls preferences={preferences} onChange={handleUpdate} />
                            </>
                        )}
                        <DangerZone />
                    </div>
                </div>

                {/* Floating Save Bar */}
                <AnimatePresence>
                    {Object.keys(unsavedChanges).length > 0 && (
                        <motion.div
                            initial={{ y: 80, opacity: 0 }}
                            animate={{ y: 0, opacity: 1 }}
                            exit={{ y: 80, opacity: 0 }}
                            className="fixed bottom-0 md:bottom-6 inset-x-0 md:right-auto md:left-1/2 md:-translate-x-1/2 z-50
                                bg-[var(--glass-bg)] max-md:bg-[var(--color-bg-secondary)] border max-md:border-x-0 max-md:border-b-0 border-[var(--glass-border)]
                                shadow-2xl backdrop-blur-xl md:rounded-2xl p-3.5 max-md:pt-2.5 max-md:pb-[max(10px,env(safe-area-inset-bottom))]
                                flex items-center gap-3 md:w-[90%] md:max-w-sm"
                        >
                            <div className="flex-1">
                                <p className="text-xs font-semibold text-[var(--text-primary)]">Unsaved changes</p>
                                <p className="text-[10px] text-[var(--text-tertiary)]">{Object.keys(unsavedChanges).length} field(s) modified</p>
                            </div>
                            <button
                                onClick={() => { setUnsavedChanges({}); loadSettings(); }}
                                className="px-3 py-1.5 max-md:h-10 max-md:text-sm rounded-lg text-xs font-medium text-[var(--text-secondary)]
                                    hover:text-[var(--text-primary)] hover:bg-[var(--glass-bg-hover)] transition-all"
                            >
                                Reset
                            </button>
                            <button
                                onClick={saveChanges}
                                disabled={isSaving || hasInvalidName}
                                className="px-4 py-1.5 max-md:h-10 max-md:px-6 max-md:text-sm rounded-lg text-xs font-semibold
                                    bg-[var(--color-primary)] text-white
                                    hover:brightness-110 disabled:opacity-50 transition-all flex items-center gap-1.5"
                            >
                                {isSaving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                                Save
                            </button>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        </div>
    );
}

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
                <InfoRow label="Data" value="Supabase (encrypted)" icon={<Shield className="w-3 h-3 text-[var(--color-success)]" />} />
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
                {isSigningOut ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
                {isSigningOut ? 'Signing out...' : 'Sign Out'}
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
    const [confirm, setConfirm] = useState<'reset' | 'delete' | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [deleteConfirmText, setDeleteConfirmText] = useState('');

    const handleClearSchedule = async () => {
        setIsLoading(true);
        try {
            await apiClient.post('/api/settings/update', { reset_schedule: true });
            toast.success('Schedule cleared. Regenerate it from the Calendar.');
            if (typeof window !== 'undefined') {
                dispatchAppEvent({ type: 'calendar-refresh' });
            }
        } catch {
            toast.error('Failed to clear schedule');
        } finally {
            setIsLoading(false);
            setConfirm(null);
        }
    };

    const handleDeleteAccount = async () => {
        if (deleteConfirmText.toLowerCase() !== 'delete') {
            toast.error('Please type "delete" to confirm');
            return;
        }
        setIsLoading(true);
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
        } catch (err: any) {
            toast.error(err.message || 'Failed to delete account');
            setIsLoading(false);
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

                {confirm !== 'reset' ? (
                    <button
                        onClick={() => setConfirm('reset')}
                        className="w-full py-2.5 rounded-xl text-sm font-semibold text-[var(--color-error)]
                            border border-[var(--color-error)]/20 hover:bg-[var(--color-error)]/5 transition-all"
                    >
                        Clear Schedule
                    </button>
                ) : (
                    <div className="flex gap-2">
                        <button
                            onClick={() => setConfirm(null)}
                            className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-[var(--text-secondary)]
                                bg-[var(--glass-bg)] hover:bg-[var(--glass-bg-hover)] transition-all"
                        >
                            Cancel
                        </button>
                        <button
                            onClick={handleClearSchedule}
                            disabled={isLoading}
                            className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white
                                bg-[var(--color-error)] hover:brightness-110 disabled:opacity-50 transition-all"
                        >
                            {isLoading ? 'Clearing...' : 'Yes, Clear'}
                        </button>
                    </div>
                )}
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

                {confirm !== 'delete' ? (
                    <button
                        onClick={() => setConfirm('delete')}
                        className="w-full py-2.5 rounded-xl text-sm font-semibold text-[var(--color-error)]
                            border border-[var(--color-error)]/20 hover:bg-[var(--color-error)]/5 transition-all"
                    >
                        Delete My Account
                    </button>
                ) : (
                    <div className="space-y-3">
                        <p className="text-xs text-[var(--text-secondary)]">
                            Type <strong className="text-[var(--color-error)]">delete</strong> to confirm permanent deletion:
                        </p>
                        <input
                            type="text"
                            value={deleteConfirmText}
                            onChange={(e) => setDeleteConfirmText(e.target.value)}
                            placeholder="Type 'delete' to confirm"
                            className="w-full px-3 py-2.5 rounded-xl text-sm bg-[var(--glass-bg)] border border-[var(--color-error)]/30
                                text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] outline-none
                                focus:border-[var(--color-error)]/50 transition-all"
                        />
                        <div className="flex gap-2">
                            <button
                                onClick={() => { setConfirm(null); setDeleteConfirmText(''); }}
                                className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-[var(--text-secondary)]
                                    bg-[var(--glass-bg)] hover:bg-[var(--glass-bg-hover)] transition-all"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleDeleteAccount}
                                disabled={isLoading || deleteConfirmText.toLowerCase() !== 'delete'}
                                className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white
                                    bg-[var(--color-error)] hover:brightness-110 disabled:opacity-50 transition-all"
                            >
                                {isLoading ? 'Deleting...' : 'Delete Everything'}
                            </button>
                        </div>
                    </div>
                )}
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
            window.open('/api/settings/export-data', '_blank');
            toast.success('Download started');
        } catch {
            toast.error('Export failed');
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
                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-500/15 text-blue-400
                            hover:bg-blue-500/25 disabled:opacity-50 transition-all flex items-center gap-1.5"
                    >
                        {isExporting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                        Download
                    </button>
                </div>
            </div>
        </div>
    );
}
