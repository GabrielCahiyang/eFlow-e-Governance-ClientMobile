import { formatManilaDateTime } from "../../../core/web/app/shared/calendarDisplay";
import { formatPeso } from "../../../core/web/app/shared/currency";
import {
  WORKFLOW_ENTITY_TYPE_OPTIONS,
  type PendingWorkflowApproval,
} from "../../../core/web/app/features/workflows/types";
import type { AppRoute } from "../../shared/routes";

export type WorkflowReviewBucket =
  | "task"
  | "subtask"
  | "project"
  | "financial"
  | "request";

const ENTITY_LABELS: Record<string, string> = Object.fromEntries(
  WORKFLOW_ENTITY_TYPE_OPTIONS.map((opt) => [opt.value, opt.label]),
);

function readStringField(
  snapshot: Record<string, unknown> | undefined,
  keys: readonly string[],
): string | undefined {
  if (!snapshot) return undefined;
  for (const key of keys) {
    const val = snapshot[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return undefined;
}

export function workflowEntityLabel(
  entityType: string,
  fallback?: string,
): string {
  return ENTITY_LABELS[entityType] || fallback || "Approval request";
}

export function workflowReviewBucket(
  entityType: string,
): WorkflowReviewBucket {
  switch (entityType) {
    case "task_submission":
      return "task";
    case "subtask_submission":
      return "subtask";
    case "project_opening":
    case "project_closeout":
      return "project";
    case "petty_cash_request":
    case "office_petty_cash":
    case "project_funding":
      return "financial";
    default:
      return "request";
  }
}

export function workflowEntityDedupKey(
  entityType: string,
  entityId: string,
): string {
  return `${entityType}:${entityId}`;
}

/**
 * Resolves a pending workflow token to its exact native Mobile screen.
 * Returns `undefined` for `general_request` (or tokens lacking parent task context),
 * signalling the caller to open `GeneralWorkflowReviewSheet` inline instead.
 */
export function pendingWorkflowRoute(
  item: PendingWorkflowApproval,
  role: string,
): AppRoute | undefined {
  const snap = item.contextSnapshot;
  const projectId = readStringField(snap, [
    "project_id",
    "projectId",
    "linked_project_id",
    "linkedProjectId",
  ]);
  const taskId = readStringField(snap, [
    "task_id",
    "taskId",
    "root_task_id",
    "rootTaskId",
    "root_id",
  ]);
  const subtaskId = readStringField(snap, [
    "subtask_id",
    "subtaskId",
    "work_node_id",
    "workNodeId",
  ]);

  switch (item.entityType) {
    case "task_submission":
      return {
        name: "task",
        id: item.entityId,
        projectId,
        view: "review",
      };
    case "subtask_submission":
      if (!taskId) return undefined;
      return {
        name: "task",
        id: taskId,
        projectId,
        nodeId: item.entityId,
        view: "subitems",
      };
    case "petty_cash_request":
      if (taskId) {
        return {
          name: "task",
          id: taskId,
          projectId,
          nodeId: subtaskId,
          view: "budget",
          recordId: item.entityId,
          recordType: "petty_cash_request",
        };
      }
      if (role !== "accounting_staff" && role !== "head") {
        return undefined;
      }
      return {
        name: role === "accounting_staff" ? "accounting_releases" : "budget",
        view: "requests",
        recordId: item.entityId,
        recordType: "petty_cash_request",
        financialOfficeId: item.originOfficeId ?? undefined,
      };
    case "office_petty_cash":
      return {
        name: "financial_reviews",
        recordType: "office_petty_cash",
        recordId: item.entityId,
        financialOfficeId: item.originOfficeId ?? undefined,
      };
    case "project_opening":
    case "project_closeout":
      return {
        name: "project",
        id: item.entityId,
      };
    case "project_funding":
      return {
        name: "project",
        id: projectId || item.entityId,
        view: "budget",
        ...(projectId
          ? { recordId: item.entityId, recordType: "project_funding" }
          : {}),
      };
    default:
      return undefined;
  }
}

export interface WorkflowQueueDisplayMeta {
  stageLabel: string;
  quorumLabel?: string;
  amountLabel?: string;
  dueLabel?: string;
  overdue: boolean;
  contextLine: string;
  sortMs: number;
}

export function formatWorkflowQueueMeta(
  item: PendingWorkflowApproval,
  nowMs = Date.now(),
): WorkflowQueueDisplayMeta {
  const stageLabel = item.nodeLabel || "Pending stage";
  const approvalsRequired = item.approvalsRequired ?? 1;
  const approvalsRecorded = item.approvalsRecorded ?? 0;
  const quorumLabel =
    item.approvalPolicy === "all_in_scope" && approvalsRequired > 1
      ? `${approvalsRecorded}/${approvalsRequired} approved`
      : undefined;

  const rawAmount = Number(item.contextSnapshot?.amount);
  const amountLabel =
    Number.isFinite(rawAmount) && rawAmount > 0
      ? formatPeso(rawAmount)
      : undefined;

  const dueMs = item.dueAt ? Date.parse(item.dueAt) : Number.NaN;
  const hasDue = Number.isFinite(dueMs);
  const overdue = hasDue && dueMs < nowMs;
  const dueDisplay = hasDue ? formatManilaDateTime(item.dueAt) : undefined;
  const dueLabel = dueDisplay
    ? overdue
      ? `Overdue · ${dueDisplay}`
      : `Due ${dueDisplay}`
    : undefined;

  const enteredMs = Date.parse(item.enteredAt);
  const sortMs = hasDue
    ? dueMs
    : Number.isFinite(enteredMs)
      ? enteredMs
      : Number.MAX_SAFE_INTEGER;

  const flowLabel = workflowEntityLabel(item.entityType, item.workflowName);
  const contextParts = [
    flowLabel,
    item.requesterName ? `From ${item.requesterName}` : undefined,
    item.officeName || undefined,
  ].filter(Boolean);

  return {
    stageLabel,
    quorumLabel,
    amountLabel,
    dueLabel,
    overdue,
    contextLine: contextParts.join(" · "),
    sortMs,
  };
}
