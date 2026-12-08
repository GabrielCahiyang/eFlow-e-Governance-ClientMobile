import { expect, jest, test } from "@jest/globals";
import type { Notification } from "../../../../core/web/app/services/notificationService";
import { readInboxNotification } from "../inboxUpdates";
import { inboxUpdateRoute } from "../inboxDestinations";

jest.mock("../../../../platform/supabase", () => ({ supabase: {} }));

const update: Notification = {
  id: "notification",
  title: "Subtask progress updated",
  type: "status_change",
  message: "Progress changed",
  createdAt: 1,
  read: false,
  taskId: "root",
  projectId: "project",
};

test("an update retains exact project, task and node identity for every mobile role", () => {
  for (const role of ["head", "member", "accounting_staff"])
    expect(inboxUpdateRoute({ ...update, workNodeId: "node-8" }, role)).toEqual(
      {
        name: "task",
        id: "root",
        projectId: "project",
        nodeId: "node-8",
        view: "subitems",
      },
    );
  expect(inboxUpdateRoute(update, "admin")).toBeUndefined();
  expect(
    inboxUpdateRoute(
      { ...update, taskId: undefined, workNodeId: "orphan" },
      "member",
    ),
  ).toBeUndefined();
});

test("task decisions and financial records retain distinct destinations", () => {
  expect(
    inboxUpdateRoute(
      { ...update, title: "Task ready for review", type: "approval_needed" },
      "head",
    ),
  ).toMatchObject({
    name: "task",
    id: "root",
    projectId: "project",
    view: "review",
  });
  expect(
    inboxUpdateRoute(
      {
        ...update,
        financialRecordId: "review-id",
        financialRecordType: "independent_liquidation_review",
      },
      "accounting_staff",
    ),
  ).toEqual({ name: "financial_reviews", id: "review-id" });
});

test("a staffing escalation opens the exact settlement for the Head only", () => {
  const notice = {
    ...update,
    financialRecordId: "liquidation-a",
    financialRecordType: "settlement_staffing",
  };
  expect(inboxUpdateRoute(notice, "head")).toEqual({
    name: "financial_reviews",
    recordId: "liquidation-a",
    recordType: "settlement_staffing",
  });
  expect(inboxUpdateRoute(notice, "accounting_staff")).toBeUndefined();
  expect(inboxUpdateRoute(notice, "member")).toBeUndefined();
});

test("an M7 Lead review notice opens its exact work details instead of the final task review", () => {
  const notice = {
    id: "notice",
    taskId: "root",
    projectId: "project",
    entityType: "m7_work_proposal",
  } as Notification;
  expect(inboxUpdateRoute(notice, "member")).toEqual({
    name: "task",
    id: "root",
    projectId: "project",
    view: "details",
  });
  expect(
    inboxUpdateRoute({ ...notice, workNodeId: "branch" }, "member"),
  ).toEqual({
    name: "task",
    id: "root",
    projectId: "project",
    nodeId: "branch",
    view: "subitems",
  });
  expect(
    inboxUpdateRoute(
      { ...notice, workNodeId: "branch", proposalId: "prop-1" },
      "member",
    ),
  ).toEqual({
    name: "task",
    id: "root",
    projectId: "project",
    nodeId: "branch",
    view: "subitems",
    recordType: "work_proposal",
    recordId: "prop-1",
  });
});

test("Personal Lead review notices open the exact Personal branch", () => {
  expect(
    inboxUpdateRoute(
      {
        ...update,
        entityType: "m7_personal_work_proposal",
        workNodeId: "branch",
      },
      "member",
    ),
  ).toEqual({
    name: "personal_project",
    id: "project",
    taskId: "root",
    nodeId: "branch",
  });
});

test("the Inbox bell update preserves the exact conversation and mentioned message", () => {
  const mention = readInboxNotification({
    id: "alert",
    title: "You were mentioned",
    type: "comment",
    conversation_id: "project-chat",
    conversation_message_id: "older-message",
  });
  for (const role of ["head", "member", "accounting_staff"])
    expect(inboxUpdateRoute(mention, role)).toEqual({
      name: "messages",
      id: "project-chat",
      recordId: "older-message",
    });
  expect(inboxUpdateRoute(mention, "admin")).toBeUndefined();
});

test("workflow stage, project approval/funding/closeout, and security notifications resolve to exact native destinations", () => {
  // General workflow approval falls through cleanly to Reviews tab
  expect(
    inboxUpdateRoute(
      {
        ...update,
        taskId: undefined,
        projectId: undefined,
        type: "workflow_approval",
        entityType: "workflow_token",
        title: "Approval requested",
      },
      "member",
    ),
  ).toEqual({ name: "inbox", view: "decisions", title: "Reviews" });

  // Workflow approval tied to a task routes directly to task review
  expect(
    inboxUpdateRoute(
      {
        ...update,
        type: "workflow_approval",
        entityType: "workflow_token",
        title: "Stage 1 review required",
      },
      "member",
    ),
  ).toEqual({
    name: "task",
    id: "root",
    projectId: "project",
    nodeId: undefined,
    view: "review",
  });

  // Project opening approval & completion review route to the exact project
  expect(
    inboxUpdateRoute(
      {
        ...update,
        taskId: undefined,
        type: "project_approval_request",
        entityType: "project_approval",
        title: "Project awaiting approval",
      },
      "head",
    ),
  ).toEqual({ name: "project", id: "project" });

  expect(
    inboxUpdateRoute(
      {
        ...update,
        taskId: undefined,
        type: "approval_needed",
        entityType: "project_completion_review",
        title: "Project completion ready",
      },
      "head",
    ),
  ).toEqual({ name: "project", id: "project" });

  // Project funding certification routes to project budget tab or accounting releases
  expect(
    inboxUpdateRoute(
      {
        ...update,
        taskId: undefined,
        type: "project_funding_certification",
        financialRecordType: "project_funding",
        financialRecordId: "pf-1",
      },
      "accounting_staff",
    ),
  ).toEqual({ name: "project", id: "project", view: "budget" });

  // Office petty cash notification routes directly to native Office Petty Cash screen
  expect(
    inboxUpdateRoute(
      {
        ...update,
        taskId: undefined,
        projectId: undefined,
        type: "petty_cash_request",
        financialRecordType: "office_petty_cash",
        financialRecordId: "opc-9",
        orgId: "office-1",
      },
      "head",
    ),
  ).toEqual({
    name: "financial_reviews",
    recordType: "office_petty_cash",
    recordId: "opc-9",
    financialOfficeId: "office-1",
  });

  // Security new sign-in alert opens native Security settings; admin-only alert returns undefined
  expect(
    inboxUpdateRoute(
      {
        ...update,
        taskId: undefined,
        projectId: undefined,
        type: "security_new_sign_in",
      },
      "member",
    ),
  ).toEqual({ name: "settings", view: "security", title: "Security" });

  expect(
    inboxUpdateRoute(
      {
        ...update,
        taskId: undefined,
        projectId: undefined,
        type: "security_alert",
      },
      "head",
    ),
  ).toBeUndefined();
});
