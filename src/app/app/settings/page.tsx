'use client';

import { leaveFor } from '@/hooks/use-account-watch';
import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { User, AlertTriangle, Clock, Brain, Save, Calendar } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { asking, freshAhead, keepAhead } from '@/lib/ahead';
import { apiClient } from '@/lib/api-client';
import { removePushSubscription } from '@/hooks/use-notifications';
import { within } from '@/lib/push-device';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import { useCommitments } from './_components/commitments-manager';
import { cleanCoachName } from '@/lib/coach/coach-name';
import { useUserStore } from '@/stores';
import { ProfilePreferences } from '@/lib/types/settings';
import { writeNotificationsEnabled } from '@/components/home/notification-scheduler';
import { dispatchAppEvent } from '@/lib/events';
import { BusyLabel } from '@/components/ui/busy-label';
import { Handoff } from '@/components/ui/handoff';
import { Sections, SettingsSkeleton } from './_components/sections';
import { SettingsFrame } from './_components/settings-frame';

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

    const [ahead] = useState(() => freshAhead('settings'));
    const [profile, setProfile] = useState<any>(ahead?.profile ?? null);
    const [preferences, setPreferences] = useState<ProfilePreferences | null>(ahead?.preferences ?? null);
    const [unsavedChanges, setUnsavedChanges] = useState<Partial<ProfilePreferences>>({});
    /** Everything changed here, saved or not: an answer that was on its way does not have it. */
    const changed = useRef<Partial<ProfilePreferences>>({});
    const [isLoaded, setIsLoaded] = useState(!!ahead);
    const [hasFailed, setHasFailed] = useState(false);
    const commitments = useCommitments();
    const [isSaving, setIsSaving] = useState(false);
    const [isSigningOut, setIsSigningOut] = useState(false);

    useEffect(() => {
        loadSettings();
    }, []);

    const loadSettings = async () => {
        setHasFailed(false);
        try {
            const asked = asking('settings');
            const res = await apiClient.get<{ profile: any; preferences: ProfilePreferences }>('/api/profile/me');
            keepAhead('settings', { profile: res.profile, preferences: res.preferences }, asked);
            setProfile(res.profile);
            const now = { ...res.preferences, ...changed.current };
            setPreferences(now);
            // Keep the scheduler's local copy of the flag in sync with the server
            if (typeof now.notifications_enabled === 'boolean') {
                writeNotificationsEnabled(now.notifications_enabled);
            }
            setIsLoaded(true);
        } catch (err) {
            setHasFailed(true);
            if (isLoaded) toast.error('Failed to load settings');
        }
    };

    const handleUpdate = (patch: Partial<ProfilePreferences>) => {
        const { low_energy_mode: _low, overwhelm_mode: _much, ...lasting } = patch;
        changed.current = { ...changed.current, ...lasting };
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
        changed.current.notifications_enabled = enabled;
        setPreferences(prev => (prev ? { ...prev, notifications_enabled: enabled } : prev));
        writeNotificationsEnabled(enabled);
        try {
            await apiClient.post('/api/settings/update', { notifications_enabled: enabled });
        } catch {
            changed.current.notifications_enabled = previous;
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
            // Something may have been changed again while this was being saved
            setUnsavedChanges(now => Object.fromEntries(Object.entries(now)
                .filter(([key, value]) => value !== unsavedChanges[key as keyof ProfilePreferences])) as Partial<ProfilePreferences>);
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
            // What was chosen stays on the screen, next to the bar that can save it again
            toast.error('Failed to save settings');
        } finally {
            setIsSaving(false);
        }
    };

    // ── Sign Out: use Supabase browser client directly ──
    const handleSignOut = async () => {
        setIsSigningOut(true);
        try {
            // Needs the session, so before it ends. Signing out never waits long for it, and also works without it.
            await within(2000, removePushSubscription(1200).catch(() => {}));
            await apiClient.post('/api/auth/logout', {});
            await supabase.auth.signOut();
            useUserStore.getState().setProfile(null);
            leaveFor('/login');
        } catch (err) {
            toast.error('Failed to sign out');
            setIsSigningOut(false);
        }
    };

    return (
        <SettingsFrame>
                <Handoff
                    isLoading={!isLoaded || !(commitments.commitments || commitments.hasFailed)}
                    hasFailed={hasFailed}
                    onRetry={() => {
                        void loadSettings();
                        if (!commitments.commitments) void commitments.loadCommitments();
                    }}
                    what="your settings"
                    skeleton={<SettingsSkeleton />}
                >
                    {() => (
                        <Sections
                            profile={profile}
                            preferences={preferences}
                            commitments={{ ...commitments, commitments: commitments.commitments ?? [] }}
                            onChange={handleUpdate}
                            onNotificationsChange={setNotificationsEnabled}
                            onSignOut={handleSignOut}
                            isSigningOut={isSigningOut}
                        />
                    )}
                </Handoff>

                {/* Floating Save Bar */}
                <AnimatePresence>
                    {Object.keys(unsavedChanges).length > 0 && (
                        <motion.div
                            data-unsaved-bar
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
                                onClick={() => { changed.current = {}; setUnsavedChanges({}); loadSettings(); }}
                                className="px-3 py-1.5 max-md:h-10 max-md:text-sm rounded-lg text-xs font-medium text-[var(--text-secondary)]
                                    hover:text-[var(--text-primary)] hover:bg-[var(--glass-bg-hover)] transition-all"
                            >
                                Reset
                            </button>
                            <button
                                onClick={saveChanges}
                                disabled={isSaving || hasInvalidName}
                                className="px-4 py-1.5 max-md:h-10 max-md:px-6 max-md:text-sm rounded-lg text-xs font-semibold
                                    bg-[var(--color-primary-fill)] text-white
                                    hover:brightness-90 dark:hover:brightness-110 disabled:opacity-50 transition-all flex items-center gap-1.5"
                            >
                                <BusyLabel isBusy={isSaving} busy="Saving…"><Save className="w-3 h-3" /> Save</BusyLabel>
                            </button>
                        </motion.div>
                    )}
                </AnimatePresence>
        </SettingsFrame>
    );
}
