import { useEffect, useMemo } from "react";
import { supabase } from "../../../platform/supabase";
import { nativeWindow } from "../../../platform/webRuntime";
import { createLiveRefreshController } from "../../shared/liveUpdates";
import { createPostgresChannel } from "../../shared/postgresChannel";
import { useFacts } from "../../shared/useFacts";
import {
  WORKFLOWS_CHANGED_EVENT,
  fetchActiveEntityStates,
  fetchEntityApprovalJourney,
  fetchMyPendingWorkflowApprovals,
  fetchMySubmittedWorkflowInstances,
} from "../../../core/web/app/features/workflows/services/workflowService";
import type {
  PendingWorkflowApproval,
  WorkflowActiveEntityState,
  WorkflowApprovalJourney,
  WorkflowInstanceStatus,
} from "../../../core/web/app/features/workflows/types";

export interface ReturnedWorkflowInstance {
  id: string;
  workflowName: string;
  entityTitle: string;
  status: WorkflowInstanceStatus;
  startedAt: string;
  completedAt: string | null;
  contextSnapshot: Record<string, unknown>;
}

const EMPTY_PENDING: PendingWorkflowApproval[] = [];
const EMPTY_RETURNED: ReturnedWorkflowInstance[] = [];

const EMPTY_STATES: Record<string, WorkflowActiveEntityState> = {};

const DOMAIN_REFRESH_EVENTS = [
  "eflow:work-updated",
  "eflow:project-setup",
  "eflow:finance-updated",
  "eflow:expenses-updated",
] as const;

/**
 * Broadcasts local domain refresh events after a workflow transition so mounted
 * task, project, budget, and expense views reload alongside WORKFLOWS_CHANGED_EVENT.
 */
export function broadcastWorkflowDomainRefresh(): void {
  for (const type of DOMAIN_REFRESH_EVENTS) {
    nativeWindow.dispatchEvent({ type });
  }
}

/**
 * Subscribes a workflow data loader to local WORKFLOWS_CHANGED_EVENT broadcasts
 * and Supabase Realtime changes on workflow_instances / workflow_active_tokens.
 */
export function useWorkflowRealtimeRefresh(
  scope: string,
  refresh: () => void,
  enabled = true,
): void {
  useEffect(() => {
    if (!enabled || !scope) return;
    const hasChannel = typeof supabase.channel === "function";
    const live = createLiveRefreshController({
      onRefresh: refresh,
      debounceMs: 220,
      maxWaitMs: 3_000,
      hasRealtime: hasChannel,
    });
    const schedule = live.schedule;
    nativeWindow.addEventListener(WORKFLOWS_CHANGED_EVENT, schedule);
    const channel = hasChannel
      ? createPostgresChannel("native-workflows:" + scope)
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "workflow_instances",
            },
            schedule,
          )
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "workflow_active_tokens",
            },
            schedule,
          )
          .subscribe(live.onChannelStatus)
      : null;
    return () => {
      live.dispose();
      nativeWindow.removeEventListener(WORKFLOWS_CHANGED_EVENT, schedule);
      if (channel && typeof supabase.removeChannel === "function") {
        void supabase.removeChannel(channel);
      }
    };
  }, [scope, refresh, enabled]);
}

/**
 * Batch-loads active multi-stage workflow state (`wf_active_entity_states`) for
 * a set of entity IDs and keeps it live via workflow events + Realtime.
 */
export function useWorkflowStates(
  entityType: string,
  entityIds: readonly string[],
  enabled = true,
) {
  const normalizedIds = useMemo(
    () => Array.from(new Set(entityIds.filter(Boolean))).sort(),
    // Join into a deterministic primitive string so unstable caller arrays don't re-trigger loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entityIds.filter(Boolean).sort().join("|")],
  );
  const idsKey = normalizedIds.join(",");
  const active = enabled && Boolean(entityType) && normalizedIds.length > 0;
  const scope = `${entityType}:${idsKey}`;

  const facts = useFacts<Record<string, WorkflowActiveEntityState>>(
    "wf-states:" + scope,
    async () => {
      try {
        return await fetchActiveEntityStates(entityType, normalizedIds);
      } catch (error) {
        if (
          error instanceof TypeError &&
          /rpc is not a function/i.test(error.message)
        ) {
          return EMPTY_STATES;
        }
        throw error;
      }
    },
    active,
  );

  useWorkflowRealtimeRefresh("states:" + scope, facts.refresh, active);

  return {
    states: active ? (facts.data ?? EMPTY_STATES) : EMPTY_STATES,
    loading: active ? facts.loading : false,
    error: active ? facts.error : undefined,
    stale: active ? facts.stale : false,
    refresh: facts.refresh,
  };
}

/**
 * Loads the complete read-only approval journey (`wf_get_entity_approval_journey`)
 * for a single entity and keeps it live via workflow events + Realtime.
 */
export function useEntityApprovalJourney(
  entityType: string,
  entityId: string,
  enabled = true,
  initialJourney: WorkflowApprovalJourney | null = null,
) {
  const active = enabled && Boolean(entityType) && Boolean(entityId);
  const scope = `${entityType}:${entityId}`;

  const facts = useFacts<WorkflowApprovalJourney | null>(
    "wf-journey:" + scope,
    async () => {
      try {
        return await fetchEntityApprovalJourney(entityType, entityId);
      } catch (error) {
        if (
          error instanceof TypeError &&
          /rpc is not a function/i.test(error.message)
        ) {
          return null;
        }
        throw error;
      }
    },
    active,
  );

  useWorkflowRealtimeRefresh("journey:" + scope, facts.refresh, active);

  const journey = active
    ? facts.data !== undefined
      ? facts.data
      : initialJourney
    : initialJourney;

  return {
    journey,
    loading: active ? facts.loading && journey == null : false,
    error: active ? facts.error : undefined,
    stale: active ? facts.stale : false,
    refresh: facts.refresh,
  };
}

/**
 * Loads every active workflow approval stage assigned to the current actor
 * (`wf_list_my_pending_approvals`) plus any returned workflow requests submitted
 * by the actor so they can resubmit inline. Refreshes live on workflow events
 * and Supabase Realtime changes.
 */
export function usePendingWorkflowApprovals(
  actor?: string,
  isAdmin = false,
  enabled = true,
) {
  const active = enabled && Boolean(actor) && !isAdmin;
  const facts = useFacts<{
    pending: PendingWorkflowApproval[];
    returned: ReturnedWorkflowInstance[];
  }>(
    "wf-pending:" + (actor || ""),
    async () => {
      try {
        const [pending, mine] = await Promise.all([
          fetchMyPendingWorkflowApprovals(),
          fetchMySubmittedWorkflowInstances(actor!).catch(() => []),
        ]);
        return {
          pending,
          returned: mine.filter((item) => item.status === "returned"),
        };
      } catch (error) {
        // Legacy unit test stubs occasionally mock `supabase` without `.rpc`.
        if (
          error instanceof TypeError &&
          /rpc is not a function/i.test(error.message)
        ) {
          return { pending: EMPTY_PENDING, returned: EMPTY_RETURNED };
        }
        throw error;
      }
    },
    active,
  );

  useWorkflowRealtimeRefresh("pending:" + (actor || ""), facts.refresh, active);

  return {
    data: active ? facts.data : undefined,
    pending: active ? (facts.data?.pending ?? EMPTY_PENDING) : EMPTY_PENDING,
    returned: active ? (facts.data?.returned ?? EMPTY_RETURNED) : EMPTY_RETURNED,
    loading: active ? facts.loading : false,
    error: active ? facts.error : undefined,
    stale: active ? facts.stale : false,
    refresh: facts.refresh,
  };
}
