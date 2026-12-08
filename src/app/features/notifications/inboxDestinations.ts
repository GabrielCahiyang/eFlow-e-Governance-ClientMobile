import type { AppRoute } from "../../shared/routes";
import type { InboxNotification } from "./inboxUpdates";
import { resolveNotificationDestination } from "../../../core/web/app/features/notifications/navigation";
import { isMobileRole } from "../../shared/mobileRoles";

export function inboxUpdateRoute(
  item: InboxNotification,
  role: string,
): AppRoute | undefined {
  if (!isMobileRole(role)) return;
  if (item.conversationId)
    return {
      name: "messages",
      id: item.conversationId,
      recordId: item.conversationMessageId,
    };
  if (
    item.entityType === "m7_personal_work_proposal" &&
    item.projectId &&
    item.taskId &&
    item.workNodeId
  )
    return {
      name: "personal_project",
      id: item.projectId,
      taskId: item.taskId,
      nodeId: item.workNodeId,
      ...(item.proposalId && {
        recordType: "work_proposal",
        recordId: item.proposalId,
      }),
    };
  if (item.entityType === "m7_work_proposal" && item.taskId)
    return {
      name: "task",
      id: item.taskId,
      projectId: item.projectId,
      nodeId: item.workNodeId,
      view: item.workNodeId ? "subitems" : "details",
      ...(item.proposalId && {
        recordType: "work_proposal",
        recordId: item.proposalId,
      }),
    };
  if (
    item.financialRecordType === "settlement_staffing" ||
    item.financialRecordType === "office_petty_cash_staffing"
  )
    return role === "head" && item.financialRecordId
      ? {
          name: "financial_reviews",
          recordId: item.financialRecordId,
          recordType: item.financialRecordType,
          financialOfficeId: item.orgId,
        }
      : undefined;
  const resolved =
    resolveNotificationDestination(item, role) ||
    (role === "accounting_staff"
      ? resolveNotificationDestination(item, "member")
      : null);
  if (
    item.financialRecordType === "independent_liquidation_review" &&
    item.financialRecordId
  )
    return { name: "financial_reviews", id: item.financialRecordId };
  const kind = resolved?.intent.kind;
  if (kind === "security") {
    if (item.type === "security_new_sign_in") {
      return { name: "settings", view: "security", title: "Security" };
    }
    return undefined;
  }
  if (kind === "announcement") return { name: "announcements" };
  if (kind === "team_intelligence")
    return { name: role === "head" ? "intelligence" : "performance" };
  if (kind === "project_approval" || kind === "project_completion_review") {
    if (item.projectId) return { name: "project", id: item.projectId };
    return { name: "inbox", view: "decisions", title: "Reviews" };
  }
  if (kind === "workflow") {
    if (item.taskId) {
      return {
        name: "task",
        id: item.taskId,
        projectId: item.projectId,
        nodeId: item.workNodeId,
        view: item.workNodeId
          ? "subitems"
          : item.type === "workflow_returned"
            ? "details"
            : "review",
      };
    }
    if (item.projectId) return { name: "project", id: item.projectId };
    if (item.financialRecordType === "office_petty_cash") {
      return {
        name: "financial_reviews",
        recordType: "office_petty_cash",
        recordId: item.financialRecordId,
        financialOfficeId: item.orgId,
      };
    }
    if (item.financialRecordId || item.financialRecordType) {
      return {
        name: role === "accounting_staff" ? "accounting_releases" : "budget",
        view: "requests",
        recordId: item.financialRecordId,
        recordType: item.financialRecordType,
        financialOfficeId: item.orgId,
      };
    }
    return { name: "inbox", view: "decisions", title: "Reviews" };
  }
  if (kind === "budget") {
    if (item.taskId) {
      return {
        name: "task",
        id: item.taskId,
        projectId: item.projectId,
        nodeId: item.workNodeId,
        view: "budget",
        recordId: item.financialRecordId,
        recordType: item.financialRecordType,
      };
    }
    if (item.financialRecordType === "office_petty_cash") {
      return {
        name: "financial_reviews",
        recordType: "office_petty_cash",
        recordId: item.financialRecordId,
        financialOfficeId: item.orgId,
      };
    }
    if (item.financialRecordType === "project_funding" && item.projectId) {
      return { name: "project", id: item.projectId, view: "budget" };
    }
    if (role === "accounting_staff") {
      return {
        name: "accounting_releases",
        recordId: item.financialRecordId,
        recordType: item.financialRecordType,
        financialOfficeId: item.orgId,
      };
    }
    if (role === "head") {
      return {
        name: "budget",
        view: "requests",
        recordId: item.financialRecordId,
        recordType: item.financialRecordType,
        financialOfficeId: item.orgId,
      };
    }
  }
  if (item.taskId) {
    // Old subitem notices do not have a reliable node identifier.
    const branch =
      item.workNodeId ||
      kind === "subtask" ||
      kind === "subtask_review" ||
      kind === "leading_task";
    return {
      name: "task",
      id: item.taskId,
      projectId: item.projectId,
      nodeId: item.workNodeId,
      view: branch ? "subitems" : kind === "task_review" ? "review" : "details",
    };
  }
  if (item.workNodeId) return;
  if (item.projectId) return { name: "project", id: item.projectId };
}
