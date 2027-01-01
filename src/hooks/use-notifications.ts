'use client';

import { useMounted } from '@/hooks/use-mounted';
import { useState, useEffect, useCallback } from 'react';
import { apiClient, ApiError } from '@/lib/api-client';
import { hasNote, isPushSupported, serviceWorkerReady, within, writeNote } from '@/lib/push-device';
import { createClient } from '@/lib/supabase/client';

type NotifPermission = 'default' | 'granted' | 'denied';

/**
 * `checking` is deliberately distinct from `inactive`: the in-app scheduler uses
 * this to decide whether it is allowed to fire, and firing during the async
 * lookup would double-notify on devices that do have push.
 */
export type PushStatus = 'checking' | 'active' | 'inactive';

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

function urlBase64ToUint8Array(base64String: string): Uint8Array {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = window.atob(base64);
    const output = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
    return output;
}

function serializeSubscription(sub: PushSubscription) {
    const json = sub.toJSON() as { keys?: { p256dh?: string; auth?: string } };
    return {
        endpoint: sub.endpoint,
        keys: {
            p256dh: json.keys?.p256dh ?? '',
            auth: json.keys?.auth ?? '',
        },
    };
}

/**
 * Make sure this device has a push subscription registered server-side.
 *
 * Safe to call on every app launch: iOS throws the subscription away when a PWA
 * is deleted and re-added, so we re-subscribe when it is gone and only hit the
 * network when the endpoint or the person changed.
 *
 * No-ops (returns false) when push is unsupported, permission is not granted, or
 * the VAPID key is not configured — never throws into a render path.
 */
export async function ensurePushSubscription(): Promise<boolean> {
    if (!isPushSupported() || !VAPID_PUBLIC_KEY) return false;
    if (Notification.permission !== 'granted') return false;

    try {
        const registration = await serviceWorkerReady();
        if (!registration) return false;

        const { data } = await createClient().auth.getSession();
        const userId = data.session?.user.id;
        if (!userId) return false;

        const subscribe = () => registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
        });
        let subscription = await registration.pushManager.getSubscription() ?? await subscribe();
        if (hasNote(userId, subscription.endpoint)) return true;

        const send = () => apiClient.post('/api/notifications/subscribe', serializeSubscription(subscription));
        try {
            await send();
        } catch (err) {
            if (!(err instanceof ApiError && err.status === 409)) throw err;
            // It belongs to who was signed in here before. With a new address the old one is dead.
            await subscription.unsubscribe();
            subscription = await subscribe();
            await send();
        }
        writeNote({ userId, endpoint: subscription.endpoint });
        return true;
    } catch (err) {
        console.warn('[Push] subscription failed:', err);
        return false;
    }
}

/**
 * Tear down this device's subscription — called when the user turns
 * notifications off, so the sender stops targeting an endpoint they muted, and
 * when they sign out. `patience`: how long to wait for the server before the
 * device is unsubscribed anyway.
 */
export async function removePushSubscription(patience = 10_000): Promise<void> {
    if (!isPushSupported()) return;

    try {
        const registration = await serviceWorkerReady();
        if (!registration) return;

        const subscription = await registration.pushManager.getSubscription();
        if (!subscription) {
            writeNote(null);
            return;
        }

        // Drop the server row first: if unsubscribe() succeeded but the DELETE
        // did not, the sender would keep pushing to a live-but-muted endpoint.
        try {
            await within(patience, apiClient.delete('/api/notifications/subscribe', { endpoint: subscription.endpoint }));
        } catch (err) {
            console.warn('[Push] failed to delete subscription server-side:', err);
        }

        await subscription.unsubscribe();
        writeNote(null);
    } catch (err) {
        console.warn('[Push] unsubscribe failed:', err);
    }
}

export function useNotifications() {
    const mounted = useMounted();
    const supported = mounted && 'Notification' in window && 'serviceWorker' in navigator;
    /** What the user just answered. Before that, what the browser remembers. */
    const [answer, setAnswer] = useState<NotifPermission | null>(null);
    const permission: NotifPermission = answer ?? (supported ? Notification.permission as NotifPermission : 'default');
    const [swRegistration, setSwRegistration] = useState<ServiceWorkerRegistration | null>(null);
    const [pushStatus, setPushStatus] = useState<PushStatus>('checking');

    useEffect(() => {
        if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
            return;
        }

        let cancelled = false;

        navigator.serviceWorker.register('/sw.js').then(reg => {
            if (!cancelled) setSwRegistration(reg);
            // Launch-time re-subscribe check (iOS invalidates on PWA reinstall).
            return ensurePushSubscription();
        }).then(active => {
            if (!cancelled) setPushStatus(active ? 'active' : 'inactive');
        }).catch(err => {
            console.warn('[Notifications] SW registration failed:', err);
            if (!cancelled) setPushStatus('inactive');
        });

        return () => { cancelled = true; };
    }, []);

    const requestPermission = useCallback(async () => {
        if (!supported) return false;
        try {
            const result = await Notification.requestPermission();
            setAnswer(result as NotifPermission);
            if (result !== 'granted') return false;

            setPushStatus((await ensurePushSubscription()) ? 'active' : 'inactive');
            return true;
        } catch {
            return false;
        }
    }, [supported]);

    const sendLocal = useCallback((title: string, body: string, url?: string) => {
        if (permission !== 'granted' || !swRegistration) return;

        swRegistration.showNotification(title, {
            body,
            icon: '/icons/app-light-192.png',
            badge: '/icons/badge-96.png',
            vibrate: [100, 50, 100],
            data: { url: url || '/app' },
        } as any);
    }, [permission, swRegistration]);

    return {
        supported,
        permission,
        pushStatus: mounted && !supported ? 'inactive' as const : pushStatus,
        requestPermission,
        sendLocal,
    };
}
