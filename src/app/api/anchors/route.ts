
import { orLog } from '@/lib/or-log';
import { secureApiRoute, apiSuccess, apiError, validateRequiredFields } from '@/lib/security/api-protection';
import { createClient } from '@/lib/supabase/server';
import { NextResponse } from 'next/server';
import { normalizeTravelMins } from '@/lib/calendar/travel';
import { getUserToday } from '@/lib/timezone';
import { addDays, parseISO } from 'date-fns';

// POST - Create a new anchor (commitment)
// POST - Create a new anchor (commitment)
export const POST = secureApiRoute(
    async (context, body) => {
        const payload = body as {
            title: string;
            start_time: string;
            end_time: string;
            days_of_week: number[];
            travel_time_before?: number;
            travel_time_after?: number;
        };

        console.log("ANCHOR REQUEST USER", context.userId);
        console.log("ANCHOR PAYLOAD", payload);

        // 1. Validation (Explicit 400)
        const validation = validateRequiredFields(payload, ['title', 'start_time', 'end_time', 'days_of_week']);
        if (!validation.valid) {
            console.warn("ANCHOR VALIDATION FAILED", validation.missing);
            return apiError(`Missing required fields: ${validation.missing.join(', ')}`, 400);
        }

        // Validate time format regex
        const timeRegex = /^\d{2}:\d{2}$/;
        if (!timeRegex.test(payload.start_time) || !timeRegex.test(payload.end_time)) {
            console.warn("ANCHOR INVALID TIME FORMAT", { start: payload.start_time, end: payload.end_time });
            return apiError('Invalid time format. Use HH:MM', 400);
        }

        // Validate logic
        if (payload.end_time <= payload.start_time) {
            console.warn("ANCHOR LOGIC ERROR: End <= Start");
            return apiError('End time must be after start time', 400);
        }

        // Validate array length
        if (!Array.isArray(payload.days_of_week) || payload.days_of_week.length === 0) {
            console.warn("ANCHOR INVALID DAYS", payload.days_of_week);
            return apiError('Select at least one day', 400);
        }

        // 2. Auth Check (Explicit 401)
        if (!context.userId) {
            console.error("ANCHOR AUTH MISSING");
            return apiError('Unauthorized: No User ID', 401);
        }

        const supabase = await createClient();

        // 3. Database Insert (The Hardened Call)
        const { data, error } = await supabase
            .from('commitments')
            .insert({
                user_id: context.userId,
                title: payload.title,
                start_time: payload.start_time,
                end_time: payload.end_time,
                days_of_week: payload.days_of_week,
                travel_time_before: normalizeTravelMins(payload.travel_time_before),
                travel_time_after: normalizeTravelMins(payload.travel_time_after),
                is_active: true
            })
            .select() // Confirm peristence
            .single();

        if (error) {
            console.error("ANCHOR INSERT ERROR", {
                message: error.message,
                details: error.details,
                hint: error.hint,
                code: error.code,
                payload,
                user_id: context.userId
            });

            // Map PG Error codes if possible, otherwise 500
            // 42501 = RLS, 23505 = Unique, 23502 = Not Null, 42703 = Invalid Column
            let status = 500;
            let errorMsg = "ANCHOR_INSERT_FAILED";

            if (error.code === '42501') {
                status = 403;
                errorMsg = "ANCHOR_FORBIDDEN_RLS";
            } else if (error.code === '42703') {
                errorMsg = "ANCHOR_SCHEMA_MISMATCH"; // Likely the day_of_week issue
            }

            return NextResponse.json({
                error: errorMsg,
                message: error.message,
                details: error.details || error.hint
            }, {
                status
            });
        }

        console.log("ANCHOR CREATED SUCCESSFULLY", data.id);

        // MATERIALIZE BLOCKS (Phase 3 Requirement)
        // Immediately project this anchor onto the calendar for the next 30 days
        let materializationWarning = null;
        try {
            const { AnchorService } = await import('@/lib/calendar/anchor-service'); // dynamic import or top-level is fine
            const today = parseISO(await getUserToday(supabase, context.userId));
            const future = addDays(today, 30);

            await AnchorService.materialize(context.userId, data, today, future, supabase);
            console.log("ANCHOR MATERIALIZED");
        } catch (matError) {
            console.error("ANCHOR MATERIALIZATION FAILED", matError);
            materializationWarning = "Commitment saved, but failed to immediately project blocks onto your calendar. They will appear upon your next weekly review.";
        }

        console.log(`[ANCHOR] Success ${data.id}`);
        if (materializationWarning) {
             return apiSuccess({ commitment: data, warning: materializationWarning }, 201);
        }
        return apiSuccess({ commitment: data }, 201);
    },
    { requireAuth: true, auditAction: 'anchor_create' }
);

// DELETE - Remove an anchor
export const DELETE = secureApiRoute(
    async (context, body) => {
        const { searchParams } = new URL(context.request.url);
        const id = searchParams.get('id');

        if (!id) {
            return apiError('Missing anchor ID', 400);
        }

        const supabase = await createClient();
        
        // 1. Take its blocks off the calendar, from today on. Past days stay as they were
        const { error: blockError } = await supabase
            .from('schedule_blocks')
            .delete()
            .eq('user_id', context.userId)
            .eq('commitment_id', id)
            .gte('date', await getUserToday(supabase, context.userId))
            .eq('status', 'planned');

        if (blockError) {
            // Deleting the commitment now would leave its blocks behind with nothing to remove them
            console.error("FAILED TO DELETE MATERIALIZED BLOCKS FOR ANCHOR", id, blockError);
            return apiError('Could not remove this commitment. Nothing was changed.', 500);
        }

        const { error } = await supabase
            .from('commitments')
            .delete()
            .eq('id', id)
            .eq('user_id', context.userId);

        if (error) {
            console.error("ANCHOR DELETE ERROR", error);
            return apiError(error.message, 500);
        }

        return apiSuccess({ success: true });
    },
    { requireAuth: true, auditAction: 'anchor_delete' }
);

// PUT - Update an anchor
export const PUT = secureApiRoute(
    async (context, body) => {
        const payload = body as {
            id: string;
            title?: string;
            start_time?: string;
            end_time?: string;
            days_of_week?: number[];
            is_active?: boolean;
            travel_time_before?: number;
            travel_time_after?: number;
        };

        if (!payload.id) {
            return apiError('Missing anchor ID', 400);
        }

        const supabase = await createClient();
        
        const updateData: any = {};
        if (payload.title !== undefined) updateData.title = payload.title;
        if (payload.start_time !== undefined) updateData.start_time = payload.start_time;
        if (payload.end_time !== undefined) updateData.end_time = payload.end_time;
        if (payload.days_of_week !== undefined) updateData.days_of_week = payload.days_of_week;
        if (payload.is_active !== undefined) updateData.is_active = payload.is_active;
        if (payload.travel_time_before !== undefined) updateData.travel_time_before = normalizeTravelMins(payload.travel_time_before);
        if (payload.travel_time_after !== undefined) updateData.travel_time_after = normalizeTravelMins(payload.travel_time_after);

        const { data, error } = await supabase
            .from('commitments')
            .update(updateData)
            .eq('id', payload.id)
            .eq('user_id', context.userId)
            .select()
            .single();

        if (error) {
            console.error("ANCHOR UPDATE ERROR", error);
            return apiError(error.message, 500);
        }

        // Travel lives on the materialized anchor blocks' meta (that is what the
        // grid and the block-based slot finders read), so keep upcoming blocks
        // in sync immediately rather than waiting for a re-materialize.
        if (payload.travel_time_before !== undefined || payload.travel_time_after !== undefined) {
            const today = await getUserToday(supabase, context.userId);
            const { data: anchorBlocks, error: blocksError } = await supabase
                .from('schedule_blocks')
                .select('id, meta')
                .eq('user_id', context.userId)
                .eq('commitment_id', payload.id)
                .gte('date', today);

            if (blocksError) {
                console.warn("ANCHOR TRAVEL SYNC FETCH FAILED", blocksError);
            } else {
                await Promise.all((anchorBlocks || []).map(b => orLog(
                    supabase
                        .from('schedule_blocks')
                        .update({
                            meta: {
                                ...((b.meta as Record<string, unknown>) || {}),
                                travel_before: data.travel_time_before ?? 0,
                                travel_after: data.travel_time_after ?? 0,
                            },
                        })
                        .eq('id', b.id)
                        .eq('user_id', context.userId),
                    'the travel time on a commitment block'
                )));
            }
        }

        // Ideally we would also update materialized blocks' times here, but for simplicity, we return success
        // and rely on weekly review or background workers to re-materialize
        return apiSuccess({ commitment: data });
    },
    { requireAuth: true, auditAction: 'anchor_update' }
);

// GET - List anchors
export const GET = secureApiRoute(
    async (context) => {
        const supabase = await createClient();
        const { data, error } = await supabase
            .from('commitments')
            .select('*')
            .eq('user_id', context.userId);

        if (error) {
            console.error("ANCHOR FETCH ERROR", error);
            return apiError(error.message, 500);
        }

        return apiSuccess({ commitments: data });
    },
    { requireAuth: true, auditAction: 'anchor_list' }
);
