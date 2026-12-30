'use client';

import { leaveFor } from '@/hooks/use-account-watch';
import { useState, useEffect, useRef } from 'react';
import { User, AlertTriangle, Clock, Brain, Calendar } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { asking, freshAhead, keepAhead } from '@/lib/ahead';
import { apiClient } from '@/lib/api-client';
import { removePushSubscription } from '@/hooks/use-notifications';
import { within } from '@/lib/push-device';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import { useCommitments } from './_components/commitments-manager';
import { useUserStore } from '@/stores';
import { ProfilePreferences } from '@/lib/types/settings';
import { writeNotificationsEnabled } from '@/components/home/notification-scheduler';
import { settingsSaver } from '@/lib/settings-saver';
import { Handoff } from '@/components/ui/handoff';
import { Sections, SettingsSkeleton } from './_components/sections';
import { SettingsFrame } from './_components/settings-frame';
import { SaveStatus } from './_components/save-status';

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
    const [preferences, setPreferences] = useState<ProfilePreferences | null>(ahead ? { ...ahead.preferences, ...settingsSaver.unsaved() } : null);
    /** Everything changed here, saved or not: an answer that was on its way does not have it. */
    const changed = useRef<Partial<ProfilePreferences>>(settingsSaver.unsaved());
    const [isLoaded, setIsLoaded] = useState(!!ahead);
    const [hasFailed, setHasFailed] = useState(false);
    const commitments = useCommitments();
    const [isSigningOut, setIsSigningOut] = useState(false);

    useEffect(() => {
        settingsSaver.opened(ahead?.preferences);
        loadSettings();
        const forget = settingsSaver.onRefused((back, reason) => {
            for (const key of Object.keys(back)) delete changed.current[key as keyof ProfilePreferences];
            setPreferences(prev => (prev ? { ...prev, ...back } : prev));
            toast.error(`That can't be saved, so it is what it was before. ${reason}`);
        });
        const onHidden = () => { if (document.visibilityState === 'hidden') settingsSaver.leave(); };
        const onGone = () => settingsSaver.leave();
        document.addEventListener('visibilitychange', onHidden);
        window.addEventListener('pagehide', onGone);
        window.addEventListener('online', settingsSaver.retry);
        return () => {
            forget();
            document.removeEventListener('visibilitychange', onHidden);
            window.removeEventListener('pagehide', onGone);
            window.removeEventListener('online', settingsSaver.retry);
            settingsSaver.left();
        };
    }, []);

    const loadSettings = async () => {
        setHasFailed(false);
        try {
            const asked = asking('settings');
            const res = await apiClient.get<{ profile: any; preferences: ProfilePreferences }>('/api/profile/me');
            keepAhead('settings', { profile: res.profile, preferences: res.preferences }, asked);
            setProfile(res.profile);
            settingsSaver.loaded(res.preferences);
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
        // These two are buttons, not something to keep: they open the coach
        const asks = patch.low_energy_mode ? "I'm in low-energy mode. Help me reduce today's schedule and focus on essentials."
            : patch.overwhelm_mode ? "I'm feeling overwhelmed. Help me handle or reschedule today's tasks." : null;
        if (asks) {
            router.push('/app/coach?mode=strategic&prompt=' + encodeURIComponent(asks));
            return;
        }
        changed.current = { ...changed.current, ...patch };
        setPreferences(prev => prev ? { ...prev, ...patch } : null);
        settingsSaver.change(patch);
    };

    // Notifications go by themselves: this device has its own part in it, and turning them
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

    // ── Sign Out: use Supabase browser client directly ──
    const handleSignOut = async () => {
        setIsSigningOut(true);
        try {
            await settingsSaver.settled();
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
        <SettingsFrame status={<SaveStatus />}>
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
        </SettingsFrame>
    );
}
