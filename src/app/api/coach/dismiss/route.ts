import { NextResponse } from 'next/server';
import { secureApiRoute, SecureApiContext } from '@/lib/security/api-protection';
import { updateBioData } from '@/lib/bio-data';

export const POST = secureApiRoute(
    async (context: SecureApiContext, body: any) => {
        try {
            const { user, supabase } = context;
            const { suggestion_id } = body;

            if (!suggestion_id) {
                return NextResponse.json(
                    { success: false, error: 'suggestion_id is required' },
                    { status: 400 }
                );
            }

            const { error } = await updateBioData(supabase, user.id, current => {
                const dismissed = (current.dismissed_suggestions as string[] | undefined) || [];
                return {
                    // The last 20 are enough
                    dismissed_suggestions: dismissed.includes(suggestion_id) ? dismissed : [...dismissed, suggestion_id].slice(-20),
                    ...(String(suggestion_id).startsWith('settings-sync') ? { needs_rescheduling: false } : {}),
                };
            });
            if (error) throw new Error(error);

            return NextResponse.json({
                success: true,
                message: 'Suggestion dismissed',
            });

        } catch (error) {
            console.error('[Coach Dismiss] Error:', error);

            return NextResponse.json({
                success: false,
                error: 'Failed to dismiss suggestion',
            }, { status: 500 });
        }
    },
    { requireAuth: true, auditAction: 'coach_dismiss' }
);
