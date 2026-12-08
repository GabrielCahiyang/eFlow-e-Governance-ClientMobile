import {nativeWindow as __nativeWindow,nativeDocument as __nativeDocument} from '../../../../../../platform/webRuntime';
import { supabase } from '../../../../lib/supabase';
/** Authoritative checks refresh on their inputs; each consumer owns its channel. */
export function subscribeProjectChecks(projectId: string, onChanged: () => void): () => void {
    let active = true;
    let queued: ReturnType<typeof setTimeout> | undefined;
    const invalidate = () => {
        if (!active || (typeof __nativeDocument !== 'undefined' && __nativeDocument.visibilityState === 'hidden'))
            return;
        // A single operation can update tasks, project revisions and reviews together.
        if (queued !== undefined)
            return;
        queued = setTimeout(() => { queued = undefined; if (active)
            onChanged(); }, 150);
    };
    const channel = supabase.channel(`readiness-${projectId}-${crypto.randomUUID()}`);
    for (const [table, column] of [
        ['project_readiness_reviews', 'project_id'], ['projects', 'id'],
        ['tasks', 'linked_project_id'], ['project_offices', 'project_id'],
        ['project_office_identities', 'project_id'],
    ])
        channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `${column}=eq.${projectId}` }, invalidate);
    // These published child/financial tables have no project_id column. Existing
    // Realtime RLS scopes their events; only the authorized project RPC is reread.
    for (const table of ['project_office_members', 'subtasks', 'petty_cash_requests', 'petty_cash_liquidations', 'work_budget_allocations'])
        channel.on('postgres_changes', { event: '*', schema: 'public', table }, invalidate);
    channel.subscribe(status => { if (status === 'SUBSCRIBED')
        invalidate(); });
    // Recover missed/unpublished changes and temporary socket outages automatically.
    const fallback = setInterval(invalidate, 15000);
    if (typeof __nativeWindow !== 'undefined') {
        __nativeWindow.addEventListener('focus', invalidate);
        __nativeWindow.addEventListener('online', invalidate);
        __nativeWindow.addEventListener('eflow:project-setup', invalidate);
        __nativeDocument.addEventListener('visibilitychange', invalidate);
    }
    return () => {
        active = false;
        clearInterval(fallback);
        if (queued !== undefined)
            clearTimeout(queued);
        if (typeof __nativeWindow !== 'undefined') {
            __nativeWindow.removeEventListener('focus', invalidate);
            __nativeWindow.removeEventListener('online', invalidate);
            __nativeWindow.removeEventListener('eflow:project-setup', invalidate);
            __nativeDocument.removeEventListener('visibilitychange', invalidate);
        }
        void supabase.removeChannel(channel);
    };
}
