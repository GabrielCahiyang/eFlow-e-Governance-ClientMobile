import { beforeEach, expect, jest, test } from "@jest/globals";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { CashReturnPanel } from "../CashReturnPanel";
import { WorkFinancialClearancePanel } from "../WorkFinancialClearancePanel";
import {
  fetchCashReturnClearance,
  fetchWorkFinancialClearance,
  type CashReturnClearance,
} from "../workFinancialClearance";
import {
  saveSharedWork,
  type SharedWorkRequest,
} from "../../../shared/sharedWorkRequest";
import { clearAllFormDrafts } from "../../../shared/formDraftMemory";
import { PublicMessageError } from "../../../shared/userMessages";
import { fetchEntityApprovalJourney } from "../../../../core/web/app/features/workflows/services/workflowService";
import type { WorkflowApprovalJourney } from "../../../../core/web/app/features/workflows/types";
let mockPending: SharedWorkRequest | undefined;
jest.mock(
  "../../../../core/web/app/features/workflows/services/workflowService",
  () => ({
    WORKFLOWS_CHANGED_EVENT: "eflow:workflows-changed",
    fetchEntityApprovalJourney: jest.fn(async () => null),
  }),
);
jest.mock("../../../../platform/supabase", () => ({
  supabase: {
    channel: () => {
      const ch = { on: () => ch, subscribe: () => ch };
      return ch;
    },
    removeChannel: async () => "ok",
  },
}));
jest.mock("../../authentication", () => ({
  useAuth: () => ({ profile: { id: "accounting" } }),
}));
jest.mock("../useCashRequestUpdates", () => ({
  useCashRequestUpdates: () => {},
}));
jest.mock("../../../shared/confirm", () => ({
  confirmAction: async () => true,
}));
jest.mock("../workFinancialClearance", () => ({
  ...jest.requireActual<typeof import("../workFinancialClearance")>(
    "../workFinancialClearance",
  ),
  fetchCashReturnClearance: jest.fn(),
  fetchWorkFinancialClearance: jest.fn(),
}));
jest.mock("../../../shared/sharedWorkRequest", () => ({
  saveSharedWork: jest.fn(),
}));
jest.mock("../../../../platform/draftStore", () => ({
  draftStore: { get: async () => mockPending },
}));
const initial: CashReturnClearance = {
  version: 1,
  liquidationId: "package",
  packageVersion: 1,
  amount: 1500,
  received: false,
  approved: false,
  receivedBy: null,
  approvedBy: null,
  reference: null,
  canAcknowledge: true,
  canApprove: false,
};
const view = () =>
  render(
    <CashReturnPanel
      rootId="task"
      liquidationId="package"
      version={1}
      amount={1500}
      onSaved={async () => {}}
    />,
  );
beforeEach(() => {
  jest.clearAllMocks();
  clearAllFormDrafts();
  mockPending = undefined;
  jest.mocked(fetchCashReturnClearance).mockResolvedValue({ ...initial });
  jest.mocked(fetchEntityApprovalJourney).mockResolvedValue(null);
  jest.mocked(saveSharedWork).mockResolvedValue({ ...initial, received: true });
});
test("Accounting 1-step verification records receipt without offering an obsolete Head approval step", async () => {
  await view();
  const acknowledge = await screen.findByRole("button", {
    name: "Acknowledge cash received",
  });
  expect(acknowledge).toBeDisabled();
  expect(
    screen.queryByRole("button", { name: "Approve cash return" }),
  ).toBeNull();
  expect(screen.queryByText(/awaiting Office Head approval/i)).toBeNull();
  expect(screen.getByText("0 / 2,000")).toBeOnTheScreen();
  await fireEvent.changeText(
    screen.getByLabelText("Receiving reference"),
    "OR-42",
  );
  expect(screen.getByText("5 / 2,000")).toBeOnTheScreen();
  expect(acknowledge).toBeEnabled();
  await fireEvent.press(acknowledge);
  await waitFor(() => expect(saveSharedWork).toHaveBeenCalledTimes(1));
  expect(jest.mocked(saveSharedWork).mock.calls[0][3]).toMatchObject({
    args: { p_action: "acknowledge", p_amount: 1500, p_reference: "OR-42" },
  });
  expect(jest.mocked(saveSharedWork).mock.calls[0][2]).toBe(
    "record_cash_return",
  );
});
test("once Accounting verifies receipt, the return is cleared in 1 step with no Office Head approval button", async () => {
  jest
    .mocked(fetchCashReturnClearance)
    .mockResolvedValue({
      ...initial,
      received: true,
      approved: false,
      receivedBy: "receiver",
      reference: "OR-42",
      canAcknowledge: false,
      canApprove: true,
    });
  await view();
  expect(
    await screen.findByText(
      "Returned cash (₱1,500.00) verified by Accounting.",
    ),
  ).toBeOnTheScreen();
  expect(screen.getByText("OR-42")).toBeOnTheScreen();
  expect(screen.queryByText(/awaiting Office Head approval/i)).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Approve cash return" }),
  ).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Acknowledge cash received" }),
  ).toBeNull();
});
test("rechecks the current return before writing; stale authority cannot acknowledge", async () => {
  await view();
  await screen.findByRole("button", { name: "Acknowledge cash received" });
  await fireEvent.changeText(
    screen.getByLabelText("Receiving reference"),
    "OR-42",
  );
  jest
    .mocked(fetchCashReturnClearance)
    .mockResolvedValue({ ...initial, canAcknowledge: false });
  await fireEvent.press(
    screen.getByRole("button", { name: "Acknowledge cash received" }),
  );
  expect(
    await screen.findByText(
      "The return or your authority changed. Refresh the receipt package.",
    ),
  ).toBeOnTheScreen();
  expect(saveSharedWork).not.toHaveBeenCalled();
});
test("an unknown return result recovers the original command instead of issuing a fresh write", async () => {
  jest
    .mocked(saveSharedWork)
    .mockImplementationOnce(async (_actor, _scope, _rpc, request) => {
      mockPending = request;
      throw new Error("Return outcome is unconfirmed.");
    });
  await view();
  await screen.findByRole("button", { name: "Acknowledge cash received" });
  await fireEvent.changeText(
    screen.getByLabelText("Receiving reference"),
    "OR-42",
  );
  await fireEvent.press(
    screen.getByRole("button", { name: "Acknowledge cash received" }),
  );
  const recover = await screen.findByRole("button", {
    name: "Check saved return action",
  });
  await fireEvent.press(recover);
  await waitFor(() => expect(saveSharedWork).toHaveBeenCalledTimes(2));
  const attempts = jest.mocked(saveSharedWork).mock.calls;
  expect(attempts[1][3]).toEqual(attempts[0][3]);
  expect(attempts[1][5]).toBe(true);
});
test("work acceptance with outstanding cash does not advertise final completion", async () => {
  jest
    .mocked(fetchWorkFinancialClearance)
    .mockResolvedValue({
      version: 1,
      rootId: "task",
      nodeId: null,
      workAccepted: true,
      cashOutstanding: true,
      completed: false,
      canFinalize: false,
    });
  await render(
    <WorkFinancialClearancePanel
      root="task"
      readOnly={false}
      onSaved={async () => {}}
    />,
  );
  expect(
    await screen.findByText(
      "Work accepted. Required receipts, cash returns and settlement must be cleared before completion.",
    ),
  ).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Mark as complete" })).toBeNull();
});
test("missing return capabilities never enable a decision", async () => {
  jest
    .mocked(fetchCashReturnClearance)
    .mockRejectedValue(
      new PublicMessageError("Return verification unavailable."),
    );
  await view();
  expect(
    await screen.findByText("Return verification unavailable."),
  ).toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: "Acknowledge cash received" }),
  ).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Approve cash return" }),
  ).toBeNull();
});

test("WorkFinancialClearancePanel renders ApprovalJourneyStrip and hides Accounting settlement when unfunded", async () => {
  const sampleJourney: WorkflowApprovalJourney = {
    instanceId: "inst-1",
    workflowKey: "task_review_flow",
    workflowName: "Task Output Review",
    versionNumber: 1,
    entityType: "task_submission",
    entityId: "task",
    entityTitle: "Unfunded Inspection",
    status: "in_progress",
    requesterId: "worker-1",
    requesterName: "Ana",
    startedAt: "2026-11-18T01:00:00Z",
    completedAt: null,
    startLabel: "Submitted",
    terminalLabel: "Approved",
    currentStepIndex: 1,
    totalSteps: 2,
    completedSteps: 0,
    stages: [
      {
        stepNumber: 1,
        nodeId: "n1",
        label: "Project Lead Review",
        targetRoleKey: "project_lead",
        targetRoleLabel: "Project Lead",
        approvalPolicy: "any_one",
        slaHours: 24,
        status: "active",
        tokenId: "tok-1",
        enteredAt: "2026-11-18T01:00:00Z",
        dueAt: null,
        approvalsRecorded: 0,
        approvalsRequired: 1,
        canAct: true,
        canReturn: true,
        canReject: false,
        assignees: [
          {
            userId: "lead-1",
            fullName: "Marco Reyes",
            roleKey: "project_lead",
            roleLabel: "Project Lead",
            hasApproved: false,
          },
        ],
        sodEscalation: null,
        decision: null,
      },
    ],
    logs: [],
  };

  jest.mocked(fetchEntityApprovalJourney).mockResolvedValue(sampleJourney);
  jest.mocked(fetchWorkFinancialClearance).mockResolvedValue({
    version: 1,
    rootId: "task",
    nodeId: null,
    workAccepted: false,
    completionSubmitted: true,
    cashOutstanding: false,
    hasFinancialActivity: false,
    financeState: "not_applicable",
    completed: false,
    canFinalize: false,
  });

  const unfundedView = await render(
    <WorkFinancialClearancePanel
      root="task"
      entityTitle="Unfunded Inspection"
      readOnly={false}
      onSaved={async () => {}}
    />,
  );
  expect(await screen.findByText("APPROVAL PROGRESS")).toBeOnTheScreen();
  expect(screen.queryByText("Accounting settlement")).toBeNull();
  expect(screen.queryByText("APPROVAL & FINANCIAL CLEARANCE")).toBeNull();
  await unfundedView.unmount();

  jest.mocked(fetchWorkFinancialClearance).mockResolvedValue({
    version: 1,
    rootId: "task",
    nodeId: null,
    workAccepted: true,
    completionSubmitted: true,
    cashOutstanding: true,
    hasFinancialActivity: true,
    financeState: "pending_accounting",
    financeMessage: "Receipts awaiting Accounting review.",
    completed: false,
    canFinalize: false,
  });

  await render(
    <WorkFinancialClearancePanel
      root="task"
      entityTitle="Funded Inspection"
      readOnly={false}
      onSaved={async () => {}}
    />,
  );
  expect(
    await screen.findByText("APPROVAL & FINANCIAL CLEARANCE"),
  ).toBeOnTheScreen();
  expect(screen.getByText("Accounting settlement")).toBeOnTheScreen();
  expect(screen.getByText("Pending Accounting")).toBeOnTheScreen();
});
