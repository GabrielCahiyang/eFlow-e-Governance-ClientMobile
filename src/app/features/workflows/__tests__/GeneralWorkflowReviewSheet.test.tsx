import { beforeEach, expect, jest, test } from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ToastProvider } from "../../../components/ui/Toast";
import { confirmAction } from "../../../shared/confirm";
import {
  advanceWorkflowToken,
  fetchEntityApprovalJourney,
  resubmitWorkflowInstance,
} from "../../../../core/web/app/features/workflows/services/workflowService";
import type { PendingWorkflowApproval } from "../../../../core/web/app/features/workflows/types";
import { GeneralWorkflowReviewSheet } from "../GeneralWorkflowReviewSheet";
import {
  formatWorkflowQueueMeta,
  pendingWorkflowRoute,
  workflowReviewBucket,
} from "../pendingApprovalRouting";

let mockActorId = "reviewer-1";
let mockRole = "member";

jest.mock("../../authentication", () => ({
  useAuth: () => ({
    profile: { id: mockActorId, role: mockRole, full_name: "Custom Reviewer" },
  }),
}));

jest.mock("../../../shared/confirm", () => ({
  confirmAction: jest.fn(),
}));

jest.mock(
  "../../../../core/web/app/features/workflows/services/workflowService",
  () => ({
    WORKFLOWS_CHANGED_EVENT: "eflow:workflows-changed",
    advanceWorkflowToken: jest.fn(),
    resubmitWorkflowInstance: jest.fn(),
    fetchEntityApprovalJourney: jest.fn(),
  }),
);

jest.mock("../../../../platform/supabase", () => {
  const channel: any = {
    on: jest.fn().mockReturnThis(),
    subscribe: jest.fn((cb?: (status: string) => void) => {
      cb?.("SUBSCRIBED");
      return channel;
    }),
  };
  return {
    supabase: {
      channel: jest.fn(() => channel),
      removeChannel: jest.fn(async () => "ok"),
    },
  };
});

function makePending(
  overrides: Partial<PendingWorkflowApproval> = {},
): PendingWorkflowApproval {
  return {
    tokenId: "tok-gen-1",
    instanceId: "inst-gen-1",
    blueprintId: "bp-1",
    workflowKey: "travel_clearance",
    workflowName: "Travel Clearance",
    versionId: "ver-1",
    versionNumber: 2,
    entityType: "general_request",
    entityId: "gen-1",
    entityTitle: "Regional Summit Travel Order",
    originOfficeId: "office-1",
    officeName: "Planning Office",
    requesterId: "req-1",
    requesterName: "Ana Santos",
    nodeId: "node-1",
    nodeLabel: "Budget Officer Check",
    targetRoleKey: "budget_officer",
    targetRoleLabel: "Budget Officer",
    approvalPolicy: "all_in_scope",
    approvalsRecorded: 1,
    approvalsRequired: 2,
    contextSnapshot: { amount: 12500 },
    enteredAt: "2026-11-18T01:00:00Z",
    dueAt: "2026-11-19T01:00:00Z",
    canReturn: true,
    canReject: true,
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockActorId = "reviewer-1";
  mockRole = "member";
  jest.mocked(confirmAction).mockResolvedValue(true);
  jest.mocked(fetchEntityApprovalJourney).mockResolvedValue(null);
});

test("pendingWorkflowRoute and workflowReviewBucket map all 8 workflow entity types cleanly", () => {
  expect(
    pendingWorkflowRoute(
      makePending({
        entityType: "task_submission",
        entityId: "task-9",
        contextSnapshot: { project_id: "proj-2" },
      }),
      "member",
    ),
  ).toEqual({ name: "task", id: "task-9", projectId: "proj-2", view: "review" });
  expect(workflowReviewBucket("task_submission")).toBe("task");

  expect(
    pendingWorkflowRoute(
      makePending({
        entityType: "subtask_submission",
        entityId: "node-7",
        contextSnapshot: { task_id: "task-9", project_id: "proj-2" },
      }),
      "member",
    ),
  ).toEqual({
    name: "task",
    id: "task-9",
    projectId: "proj-2",
    nodeId: "node-7",
    view: "subitems",
  });
  expect(workflowReviewBucket("subtask_submission")).toBe("subtask");

  expect(
    pendingWorkflowRoute(
      makePending({
        entityType: "petty_cash_request",
        entityId: "req-5",
        contextSnapshot: { task_id: "task-9", subtask_id: "sub-2" },
      }),
      "head",
    ),
  ).toEqual({
    name: "task",
    id: "task-9",
    projectId: undefined,
    nodeId: "sub-2",
    view: "budget",
    recordId: "req-5",
    recordType: "petty_cash_request",
  });
  expect(workflowReviewBucket("petty_cash_request")).toBe("financial");

  expect(
    pendingWorkflowRoute(
      makePending({
        entityType: "office_petty_cash",
        entityId: "opc-4",
        originOfficeId: "off-1",
      }),
      "head",
    ),
  ).toEqual({
    name: "financial_reviews",
    recordType: "office_petty_cash",
    recordId: "opc-4",
    financialOfficeId: "off-1",
  });

  expect(
    pendingWorkflowRoute(
      makePending({ entityType: "project_opening", entityId: "proj-10" }),
      "head",
    ),
  ).toEqual({ name: "project", id: "proj-10" });
  expect(workflowReviewBucket("project_opening")).toBe("project");

  expect(
    pendingWorkflowRoute(
      makePending({ entityType: "project_funding", entityId: "proj-10" }),
      "accounting_staff",
    ),
  ).toEqual({ name: "project", id: "proj-10", view: "budget" });
  expect(workflowReviewBucket("project_funding")).toBe("financial");

  expect(
    pendingWorkflowRoute(
      makePending({ entityType: "project_closeout", entityId: "proj-10" }),
      "head",
    ),
  ).toEqual({ name: "project", id: "proj-10" });
  expect(workflowReviewBucket("project_closeout")).toBe("project");

  expect(
    pendingWorkflowRoute(makePending({ entityType: "general_request" }), "member"),
  ).toBeUndefined();
  expect(workflowReviewBucket("general_request")).toBe("request");
});

test("formatWorkflowQueueMeta formats quorum, peso amount, and Asia/Manila SLA due/overdue", () => {
  const item = makePending();
  const upcoming = formatWorkflowQueueMeta(
    item,
    Date.parse("2026-11-18T12:00:00Z"),
  );
  expect(upcoming.stageLabel).toBe("Budget Officer Check");
  expect(upcoming.quorumLabel).toBe("1/2 approved");
  expect(upcoming.amountLabel).toBe("₱12,500.00");
  expect(upcoming.overdue).toBe(false);
  expect(upcoming.dueLabel).toBe("Due 11/19/2026, 09:00 AM");

  const late = formatWorkflowQueueMeta(
    item,
    Date.parse("2026-11-19T05:00:00Z"),
  );
  expect(late.overdue).toBe(true);
  expect(late.dueLabel).toBe("Overdue · 11/19/2026, 09:00 AM");
});

test("GeneralWorkflowReviewSheet renders general_request details and approves token", async () => {
  jest.mocked(advanceWorkflowToken).mockResolvedValue({
    instanceId: "inst-gen-1",
    status: "completed",
  });
  const onClose = jest.fn();
  const onCompleted = jest.fn(async () => {});

  await render(
    <ToastProvider>
      <GeneralWorkflowReviewSheet
        open
        pendingItem={makePending()}
        onClose={onClose}
        onCompleted={onCompleted}
      />
    </ToastProvider>,
  );

  expect(screen.getByText("Regional Summit Travel Order")).toBeOnTheScreen();
  expect(screen.getByText("1/2 approved")).toBeOnTheScreen();
  expect(screen.getByText("₱12,500.00")).toBeOnTheScreen();
  expect(screen.getByText("Ana Santos")).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole("button", { name: "Approve" }));

  await waitFor(() =>
    expect(advanceWorkflowToken).toHaveBeenCalledWith(
      "tok-gen-1",
      "approve",
      "",
    ),
  );
  expect(onCompleted).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("GeneralWorkflowReviewSheet blocks self-approval via SoD and supports requester resubmission", async () => {
  mockActorId = "req-1";
  const sodView = await render(
    <ToastProvider>
      <GeneralWorkflowReviewSheet
        open
        pendingItem={makePending({ requesterId: "req-1" })}
        onClose={jest.fn()}
      />
    </ToastProvider>,
  );

  expect(
    screen.getByText(/Separation of Duties requires an independent approver/),
  ).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  await sodView.unmount();

  jest.mocked(resubmitWorkflowInstance).mockResolvedValue(undefined);
  const onClose = jest.fn();
  const onCompleted = jest.fn(async () => {});

  await render(
    <ToastProvider>
      <GeneralWorkflowReviewSheet
        open
        returnedItem={{
          id: "inst-ret-1",
          workflowName: "Travel Clearance",
          entityTitle: "Regional Summit Travel Order",
          status: "returned",
          startedAt: "2026-11-18T01:00:00Z",
          completedAt: null,
          contextSnapshot: { amount: 12500 },
        }}
        onClose={onClose}
        onCompleted={onCompleted}
      />
    </ToastProvider>,
  );

  await fireEvent.changeText(
    screen.getByLabelText("Resubmission note"),
    "Uploaded itinerary.",
  );
  await fireEvent.press(
    screen.getByRole("button", { name: "Resubmit request" }),
  );

  await waitFor(() =>
    expect(resubmitWorkflowInstance).toHaveBeenCalledWith(
      "inst-ret-1",
      "Uploaded itinerary.",
    ),
  );
  expect(onCompleted).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
});
