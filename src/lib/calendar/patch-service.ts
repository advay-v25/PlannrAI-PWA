
import { PlainError } from '@/lib/api/plain-error';
import { createClient } from '@/lib/supabase/server';
import { CanonicalPatch, CanonicalPatchSchema } from '@/lib/ai/schemas';
import { ScheduleBlock } from '@/types/database';
import { SupabaseClient } from '@supabase/supabase-js';

export type PatchResult = {
    ok: boolean;
    request_id: string;
    version_id?: string;
    diff_summary?: { created: number; moved: number; updated: number; deleted: number };
    blocks?: ScheduleBlock[];
    error?: string;
    warnings?: string[];
};

/** What someone can change of a block. */
const EDITED = ['title', 'date', 'start_time', 'end_time'] as const;

export class PatchService {

    /**
     * Preview a patch without applying it.
     */
    static async preview(
        userId: string,
        patch: CanonicalPatch,
        range: { start: string; end: string },
        supabase: SupabaseClient
    ) {
        const requestId = crypto.randomUUID();

        // 1. Fetch Current State
        const { data: currentBlocks, error } = await supabase
            .from('schedule_blocks')
            .select('*')
            .eq('user_id', userId)
            .gte('date', range.start)
            .lte('date', range.end);

        if (error) throw new Error(`Failed to fetch blocks: ${error.message}`);

        // 2. Simulate Patch
        const beforeMap = new Map<string, ScheduleBlock>(currentBlocks.map(b => [b.id, b]));
        const afterMap = new Map<string, ScheduleBlock>(currentBlocks.map(b => [b.id, b]));

        const diff = { created: [] as any[], moved: [] as any[], updated: [] as any[], deleted: [] as any[] };
        const warnings: string[] = [];

        for (const change of patch.changes) {
            // Check Lock Violations
            if (change.op === 'MOVE' || change.op === 'UPDATE' || change.op === 'DELETE') {
                const block = beforeMap.get(change.block_id);
                if (!block) {
                    warnings.push(`Block ${change.block_id} not found.`);
                    continue; // Skip simulation for missing block
                }

                if (block.is_locked || block.commitment_id || block.block_type === 'meal' || block.block_type === 'sleep') {
                    throw new PlainError(`Cannot modify locked/anchor block: ${block.title}`);
                }
            }

            // Simulate
            if (change.op === 'CREATE') {
                const tempId = crypto.randomUUID();
                const newBlock = { ...change.block, id: tempId, user_id: userId };
                afterMap.set(tempId, newBlock as any);
                diff.created.push(newBlock);
            }
            else if (change.op === 'MOVE') {
                const block = afterMap.get(change.block_id);
                if (block) {
                    const original = beforeMap.get(block.id);
                    block.date = change.new_date;
                    block.start_time = change.new_start_time;
                    block.end_time = change.new_end_time;
                    diff.moved.push({ id: block.id, title: block.title, from: original, to: { ...block } });
                }
            }
            else if (change.op === 'UPDATE') {
                const block = afterMap.get(change.block_id);
                if (block) {
                    Object.assign(block, change.fields);
                    diff.updated.push({ id: block.id, fields: change.fields });
                }
            }
            else if (change.op === 'DELETE') {
                if (afterMap.has(change.block_id)) {
                    const block = afterMap.get(change.block_id);
                    afterMap.delete(change.block_id);
                    diff.deleted.push(block);
                }
            }
        }

        return {
            ok: true,
            request_id: requestId,
            preview: {
                before_blocks: Array.from(beforeMap.values()),
                after_blocks: Array.from(afterMap.values()),
                diff,
                warnings
            }
        };
    }

    /**
     * Apply a patch transactionally (best effort).
     */
    static async apply(
        userId: string,
        patch: CanonicalPatch,
        range: { start: string; end: string },
        supabaseClient?: SupabaseClient
    ): Promise<PatchResult> {
        const requestId = crypto.randomUUID();
        const supabase = supabaseClient || await createClient();

        // 1. Preview (Validation)
        let previewResult;
        try {
            previewResult = await this.preview(userId, patch, range, supabase);
        } catch (e: any) {
            return { ok: false, request_id: requestId, error: e.message };
        }

        // 2. Snapshot BEFORE
        const { data: beforeBlocks } = await supabase
            .from('schedule_blocks')
            .select('*')
            .eq('user_id', userId)
            .gte('date', range.start)
            .lte('date', range.end);

        // 3. Execution (Sequential)
        try {
            for (const change of patch.changes) {
                if (change.op === 'CREATE') {
                    let end_time = change.block.end_time;
                    if (end_time && change.block.start_time) {
                        const t2m = (t: string) => { const [h,m] = t.split(':').map(Number); return (h||0)*60 + (m||0); };
                        if (t2m(end_time) <= t2m(change.block.start_time)) end_time = '23:59:59';
                    }
                    const { error } = await supabase.from('schedule_blocks').insert({
                        ...change.block,
                        end_time,
                        user_id: userId,
                        created_at: new Date().toISOString()
                    });
                    if (error) throw error;
                }
                else if (change.op === 'MOVE') {
                    let end_time = change.new_end_time;
                    if (end_time && change.new_start_time) {
                        const t2m = (t: string) => { const [h,m] = t.split(':').map(Number); return (h||0)*60 + (m||0); };
                        if (t2m(end_time) <= t2m(change.new_start_time)) end_time = '23:59:59';
                    }
                    const { error } = await supabase.from('schedule_blocks')
                        .update({
                            date: change.new_date,
                            start_time: change.new_start_time,
                            end_time: end_time
                        })
                        .eq('id', change.block_id)
                        .eq('user_id', userId);
                    if (error) throw error;
                }
                else if (change.op === 'UPDATE') {
                    const { error } = await supabase.from('schedule_blocks')
                        .update(change.fields)
                        .eq('id', change.block_id)
                        .eq('user_id', userId);
                    if (error) throw error;
                }
                else if (change.op === 'DELETE') {
                    const { error } = await supabase.from('schedule_blocks')
                        .delete()
                        .eq('id', change.block_id)
                        .eq('user_id', userId);
                    if (error) throw error;
                }
            }
        } catch (err: any) {
            console.error('Patch Execution Failed', err);
            return { ok: false, request_id: requestId, error: err.message };
        }

        // 4. Snapshot AFTER
        const { data: afterBlocks } = await supabase
            .from('schedule_blocks')
            .select('*')
            .eq('user_id', userId)
            .gte('date', range.start)
            .lte('date', range.end);

        // 5. Create Version
        const { data: version, error: verError } = await supabase
            .from('schedule_versions')
            .insert({
                user_id: userId,
                week_start: range.start,
                source: 'manual',
                reason: patch.reason,
                snapshot_before: beforeBlocks,
                snapshot_after: afterBlocks,
                patch_json: patch,
                request_id: requestId,
                is_active: true
            })
            .select('id')
            .single();

        if (verError) {
            console.error('Version creation failed', verError);
        }

        return {
            ok: true,
            request_id: requestId,
            version_id: version?.id,
            diff_summary: {
                created: previewResult.preview.diff.created.length,
                moved: previewResult.preview.diff.moved.length,
                updated: previewResult.preview.diff.updated.length,
                deleted: previewResult.preview.diff.deleted.length
            },
            blocks: afterBlocks || []
        };
    }

    /**
     * Undo a specific version (restore snapshot_before).
     */
    static async undo(
        userId: string,
        versionId: string | undefined, // Valid ID or undefined for latest
        range: { start: string; end: string },
        supabaseClient?: SupabaseClient
    ) {
        const requestId = crypto.randomUUID();
        const supabase = supabaseClient || await createClient();

        // 1. Fetch Version
        let query = supabase.from('schedule_versions').select('*').eq('user_id', userId);

        if (versionId) {
            query = query.eq('id', versionId);
        } else {
            // Latest
            query = query
                .order('created_at', { ascending: false })
                .limit(1);
        }

        const { data: versions, error } = await query;
        const version = versions?.[0];

        if (error || !version) {
            throw new PlainError('Version not found for undo');
        }

        // 2. Restore Snapshot Before
        if (!version.snapshot_before) {
            throw new Error('No snapshot_before found in version');
        }
        const snapshot = (version.snapshot_before as ScheduleBlock[]).filter(b => b.date >= range.start && b.date <= range.end);

        // 3. Apply Snapshot (Accurate Restore)
        const snapshotIds = new Set(snapshot.map(b => b.id));

        // 3.1 Fetch current blocks in range
        const { data: currentBlocks, error: readError } = await supabase
            .from('schedule_blocks')
            .select('*')
            .eq('user_id', userId)
            .gte('date', range.start)
            .lte('date', range.end);
        if (readError) throw new Error(`Undo could not read the calendar: ${readError.message}`);

        // What was ticked off or missed since then really happened, so it keeps its mark
        const marks = new Map((currentBlocks || []).filter(b => b.status && b.status !== 'planned').map(b => [b.id, b.status]));

        // What is as the change left it goes back. What was added, moved, edited or deleted since stays that way.
        // Older versions did not remember how it was left.
        const left: Map<string, any> | null = Array.isArray(version.snapshot_after)
            ? new Map((version.snapshot_after as any[]).map(b => [b.id, b])) : null;
        const now = new Map((currentBlocks || []).map(b => [b.id, b]));
        const isTouched = (id: string) => {
            const was = left?.get(id), is = now.get(id);
            return !!was && (!is || EDITED.some(key => (was[key] ?? null) !== (is[key] ?? null)));
        };
        const restored = snapshot.filter(b => !isTouched(b.id));

        // 3.2 Put the old blocks back first, so a failure here leaves the calendar as it was
        if (restored.length > 0) {
            const { error: upsertError } = await supabase.from('schedule_blocks')
                .upsert(restored.map(b => ({ ...b, user_id: userId, status: marks.get(b.id) ?? b.status })));

            if (upsertError) throw new Error(`Undo restore failed: ${upsertError.message}`);
        }

        // 3.3 Delete what it added, but never something the user has done
        const idsToDelete = (currentBlocks || [])
            .filter(b => !snapshotIds.has(b.id) && b.status !== 'done' && (!left || left.has(b.id)))
            .map(b => b.id);
        if (idsToDelete.length > 0) {
            const { error: deleteError } = await supabase.from('schedule_blocks')
                .delete()
                .eq('user_id', userId)
                .in('id', idsToDelete);
            if (deleteError) throw new Error(`Undo could not remove the newer blocks: ${deleteError.message}`);
        }

        // 4. Create Undo Entry
        // An empty snapshot_before here would make undoing the undo clear the whole range
        const { error: logError } = await supabase.from('schedule_versions').insert({
            user_id: userId,
            week_start: range.start,
            source: 'undo',
            reason: `Undo version ${version.id}`,
            snapshot_before: currentBlocks || [],
            snapshot_after: snapshot,
            request_id: requestId
        });
        if (logError) console.error('[PatchService] Could not record the undo:', logError.message);

        return {
            ok: true,
            request_id: requestId,
            reverted_to_version_id: version.id,
            blocks: snapshot
        };
    }

    /**
     * Normalize older patch formats/AI formats to CanonicalPatch.
     */
    static normalize(patch: any): CanonicalPatch {
        // If already canonical, return
        const isCanonical = patch.changes && Array.isArray(patch.changes);
        if (isCanonical) return patch as CanonicalPatch;

        // Convert "ops" (CoachV4) to "changes"
        if (patch.ops && Array.isArray(patch.ops)) {
            const changes = patch.ops.map((op: any) => {
                const type = (op.op || '').toLowerCase();
                // "create" or "create_event" or "CREATE"
                if (type.includes('create')) {
                    const block = op.block || op.event || op.payload;
                    return {
                        op: 'CREATE',
                        block: block
                    };
                }
                if (type.includes('move')) {
                    const start = op.to_start || op.new_start_time;
                    const end = op.to_end || op.new_end_time;
                    const date = op.new_date || (start ? start.split('T')[0] : '');
                    return {
                        op: 'MOVE',
                        block_id: op.block_id || op.event_id,
                        new_date: date,
                        new_start_time: start,
                        new_end_time: end
                    };
                }
                if (type.includes('update')) {
                    return {
                        op: 'UPDATE',
                        block_id: op.block_id || op.event_id,
                        fields: op.fields || op.payload
                    };
                }
                if (type.includes('delete')) {
                    return {
                        op: 'DELETE',
                        block_id: op.block_id || op.event_id
                    };
                }
                return null;
            }).filter(Boolean);

            return {
                reason: patch.reason || 'Patch',
                changes: changes as any[]
            };
        }

        throw new Error('Unknown patch format: ' + JSON.stringify(patch));
    }
}
