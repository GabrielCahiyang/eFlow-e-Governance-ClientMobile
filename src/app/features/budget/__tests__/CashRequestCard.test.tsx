import { beforeEach, expect, jest, test } from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Linking } from "react-native";
import { ToastProvider } from "../../../components/ui/Toast";
import { CashRequestCard } from "../CashRequestCard";
import type { CashRequestBundle } from "../focusedSubtaskFunding";
import type { PettyCashRequest } from "../../../../core/web/app/features/budget/types";
import type { WorkflowActiveEntityState } from "../../../../core/web/app/features/workflows/types";
import {
  decidePettyCashLeaderReview,
  decidePettyCashRequest,
} from "../../../../core/web/app/features/budget/services/budgetService";

let mockRole = "accounting_staff";
let mockUserId = "accountant-1";
const mockCreateReceiptSignedUrl = jest.fn(
  async (_path: string) => "https://example.test/receipt.pdf",
);
const mockAdvanceWorkflowToken = jest.fn(
  async (_tokenId: string, _action: string, _remarks: string) => ({
    instanceId: "inst-cash-1",
    status: "completed" as const,
  }),
);
const mockConfirmAction = jest.fn(async () => true);

jest.mock("../../../../platform/supabase", () => ({
  supabase: { removeChannel: jest.fn() },
}));

jest.mock("../../../shared/confirm", () => ({
  confirmAction: (...args: unknown[]) => mockConfirmAction(...(args as [])),
}));

jest.mock(
  "../../../../core/web/app/features/workflows/services/workflowService",
  () => ({
    WORKFLOWS_CHANGED_EVENT: "eflow:workflows-changed",
    advanceWorkflowToken: (
      tokenId: string,
      action: string,
      remarks: string,
    ) => mockAdvanceWorkflowToken(tokenId, action, remarks),
    fetchActiveEntityStates: jest.fn(async () => ({})),
    fetchEntityApprovalJourney: jest.fn(async () => null),
    resubmitWorkflowInstance: jest.fn(async () => ({})),
  }),
);

jest.mock("../../authentication", () => ({
  useAuth: () => ({
    profile: {
      id: mockUserId,
      role: mockRole,
      org_id: "office-a",
      is_active: true,
    },
    organization: { id: "office-a", head_user_id: "head-a", name: "Engineering Office" },
    can: () => true,
  }),
}));

jest.mock("../SettlementPanel", () => ({ SettlementPanel: () => null }));
jest.mock("../LiquidationSheet", () => ({ LiquidationSheet: () => null }));
jest.mock("../../../../core/web/app/features/budget/services/budgetService", () => ({
  cancelContextualCashRequest: jest.fn(),
  acknowledgePettyCashRelease: jest.fn(),
  createReceiptSignedUrl: (...args: Parameters<typeof mockCreateReceiptSignedUrl>) =>
    mockCreateReceiptSignedUrl(...args),
  decidePettyCashRequest: jest.fn(),
  decidePettyCashLeaderReview: jest.fn(),
  recordAccountingRelease: jest.fn(),
}));

const baseRequest: PettyCashRequest = {
  id: "req-10",
  requestNumber: 10,
  fiscalBudgetId: "fb-1",
  commitmentId: "com-1",
  allocationId: "alloc-1",
  orgId: "office-a",
  fundingOrgId: "office-a",
  requesterOrgId: "office-a",
  taskId: "task-1",
  requesterId: "member-1",
  requesterName: "M. Reyes",
  taskTitle: "Site Fiber Upgrade",
  purpose: "Office internet & printer toner",
  requestedAmount: 4500,
  approvedAmount: 4250,
  releasedAmount: 4250,
  neededBy: "2026-11-20",
  status: "liquidation_submitted",
  createdAt: 1,
  updatedAt: 2,
};

const baseBundle: CashRequestBundle = {
  summary: { perReceiptLimit: 5000 },
  allocationLines: [],
  itemizedCashAvailable: false,
  releases: [
    {
      id: "rel-1",
      requestId: "req-10",
      orgId: "office-a",
      scheduledDate: "2026-11-18",
      amount: 4250,
      status: "released",
      voucherNumber: "PCV-2026-010",
      releaseMethod: "cash",
      createdAt: 1,
    },
  ],
  liquidations: [
    {
      id: "liq-1",
      requestId: "req-10",
      version: 1,
      status: "submitted",
      declaredSpent: 3890,
      returnedAmount: 360,
      note: "OR #44192 fiber bill and toner invoice.",
      submittedAt: 3,
      receipts: [
        {
          id: "rec-1",
          liquidationId: "liq-1",
          vendor: "FiberCorp",
          receiptDate: "2026-11-18",
          description: "Monthly fiber billing",
          amount: 2490,
          fileName: "OR-44192.pdf",
          filePath: "receipts/or-44192.pdf",
          mimeType: "application/pdf",
          fileSize: 1024,
        },
      ],
    } as unknown as CashRequestBundle["liquidations"][number],
  ],
};

beforeEach(() => {
  mockRole = "accounting_staff";
  mockUserId = "accountant-1";
  mockCreateReceiptSignedUrl.mockClear();
  mockAdvanceWorkflowToken.mockClear();
  mockConfirmAction.mockClear();
  mockConfirmAction.mockResolvedValue(true);
  jest.mocked(decidePettyCashRequest).mockClear();
  jest.mocked(decidePettyCashLeaderReview).mockClear();
  jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
});

test("renders compact hero with project link, keeps breakdown collapsed initially, and opens receipt pills", async () => {
  const onOpenProject = jest.fn();
  await render(
    <CashRequestCard
      request={baseRequest}
      bundle={baseBundle}
      onOpenProject={onOpenProject}
      onSaved={async () => {}}
    />,
  );

  expect(screen.getByText("FR-00010 · M. Reyes")).toBeOnTheScreen();
  expect(screen.getByText("Office internet & printer toner")).toBeOnTheScreen();
  expect(screen.getByText("Cash releases")).toBeOnTheScreen();
  expect(screen.getByText("Receipt package · v1")).toBeOnTheScreen();

  // Amount breakdown defaults collapsed (summary line shows, detail labels hidden until expanded)
  expect(screen.queryByText("Settled expenditure")).toBeNull();
  await fireEvent.press(
    screen.getByRole("button", { name: "View amount breakdown" }),
  );
  expect(screen.getByText("Settled expenditure")).toBeOnTheScreen();
  await fireEvent.press(
    screen.getByRole("button", { name: "Hide amount breakdown" }),
  );
  expect(screen.queryByText("Settled expenditure")).toBeNull();

  // Linked project opens directly from Hero footer
  await fireEvent.press(
    screen.getByRole("button", { name: "Open linked project" }),
  );
  expect(onOpenProject).toHaveBeenCalledTimes(1);

  // Horizontal receipt chip opens signed URL
  await fireEvent.press(
    screen.getByRole("button", { name: /FiberCorp · ₱2,490\.00 · Open receipt/ }),
  );
  expect(mockCreateReceiptSignedUrl).toHaveBeenCalledWith("receipts/or-44192.pdf");
});

test("scheduled release stays gated behind accounting release permission when readOnly is true", async () => {
  const scheduledRequest: PettyCashRequest = {
    ...baseRequest,
    status: "scheduled_for_release",
    releasedAmount: undefined,
  };
  const scheduledBundle: CashRequestBundle = {
    ...baseBundle,
    liquidations: [],
    releases: [
      {
        ...baseBundle.releases[0],
        status: "scheduled",
      },
    ],
  };

  const view = await render(
    <CashRequestCard
      request={scheduledRequest}
      bundle={scheduledBundle}
      readOnly
      onSaved={async () => {}}
    />,
  );
  expect(screen.queryByRole("button", { name: "Record cash release" })).toBeNull();

  await view.rerender(
    <CashRequestCard
      request={scheduledRequest}
      bundle={scheduledBundle}
      readOnly={false}
      onSaved={async () => {}}
    />,
  );
  expect(
    screen.getByRole("button", { name: "Record cash release" }),
  ).toBeOnTheScreen();
});

const pendingCashRequest: PettyCashRequest = {
  ...baseRequest,
  id: "req-pending-1",
  requestNumber: 42,
  status: "pending_department_approval",
  approvedAmount: undefined,
  releasedAmount: undefined,
  purpose: "Field inspection van fuel",
};

const emptyCashBundle: CashRequestBundle = {
  summary: { perReceiptLimit: 5000 },
  allocationLines: [],
  itemizedCashAvailable: false,
  releases: [],
  liquidations: [],
};

const activeCashWorkflowState: WorkflowActiveEntityState = {
  instanceId: "inst-cash-1",
  workflowKey: "task_cash_request_v2",
  workflowName: "Task Cash Request",
  instanceStatus: "in_progress",
  tokenId: "tok-cash-1",
  nodeId: "node-1",
  nodeLabel: "Budget Officer Review",
  targetRoleKey: "budget_officer",
  targetRoleLabel: "Budget Officer",
  approvalPolicy: "all_in_scope",
  approvalsRecorded: 1,
  approvalsRequired: 2,
  dueAt: "2026-12-09T09:00:00Z",
  canAct: true,
  canReturn: true,
  canReject: true,
  currentStepIndex: 1,
  totalSteps: 2,
  completedSteps: 0,
  currentAssignees: ["Budget Officer Cruz"],
  nextNodeLabel: "Final Budget Sign-off",
  nextRoleLabel: "Office Head",
  nextAssignees: ["Head Santos"],
};

test("token-first dynamic workflow renders stage badge, quorum, Manila SLA, and WorkflowActionBar instead of legacy buttons", async () => {
  mockRole = "accounting_staff";
  mockUserId = "accountant-1";
  const onSaved = jest.fn(async () => {});

  await render(
    <ToastProvider>
      <CashRequestCard
        request={pendingCashRequest}
        bundle={emptyCashBundle}
        workflowState={activeCashWorkflowState}
        onSaved={onSaved}
      />
    </ToastProvider>,
  );

  expect(screen.getByText("Pending Budget Officer Review")).toBeOnTheScreen();
  expect(
    screen.getByText("Stage 1/2 · Budget Officer Review"),
  ).toBeOnTheScreen();
  expect(screen.getByText("Budget Officer")).toBeOnTheScreen();
  expect(screen.getByText("1 of 2 approved")).toBeOnTheScreen();
  expect(screen.getByText(/Due 12\/09\/2026/)).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Approve" })).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Send back" })).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Reject" })).toBeOnTheScreen();
  // Legacy approval buttons must be suppressed when dynamic workflow is active
  expect(screen.queryByRole("button", { name: "Authorize request" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Reject request" })).toBeNull();

  await fireEvent.press(screen.getByRole("button", { name: "Approve" }));

  await waitFor(() => {
    expect(mockAdvanceWorkflowToken).toHaveBeenCalledWith(
      "tok-cash-1",
      "approve",
      "",
    );
  });
  expect(onSaved).toHaveBeenCalledTimes(1);
  expect(decidePettyCashRequest).not.toHaveBeenCalled();
  expect(decidePettyCashLeaderReview).not.toHaveBeenCalled();
});

test("waiting workflow stage renders read-only status and enforces requester and admin separation of duties", async () => {
  mockRole = "head";
  mockUserId = "head-a";

  const view = await render(
    <ToastProvider>
      <CashRequestCard
        request={pendingCashRequest}
        bundle={emptyCashBundle}
        workflowState={{
          ...activeCashWorkflowState,
          canAct: false,
          tokenId: null,
        }}
        onSaved={async () => {}}
      />
    </ToastProvider>,
  );

  expect(
    screen.getByText(
      /Waiting on: Budget Officer Review \(Budget Officer Cruz\) · Next: Final Budget Sign-off \(Head Santos\)/,
    ),
  ).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Authorize request" })).toBeNull();

  // Requester SoD: even if workflowState carries canAct: true, requester cannot decide own request
  mockRole = "member";
  mockUserId = "member-1";
  await view.rerender(
    <ToastProvider>
      <CashRequestCard
        request={pendingCashRequest}
        bundle={emptyCashBundle}
        workflowState={activeCashWorkflowState}
        onSaved={async () => {}}
      />
    </ToastProvider>,
  );
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Authorize request" })).toBeNull();

  // Admin read-only: admin never sees approval buttons
  mockRole = "admin";
  mockUserId = "admin-1";
  await view.rerender(
    <ToastProvider>
      <CashRequestCard
        request={pendingCashRequest}
        bundle={emptyCashBundle}
        workflowState={activeCashWorkflowState}
        onSaved={async () => {}}
      />
    </ToastProvider>,
  );
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Authorize request" })).toBeNull();
});

test("falls back to legacy head authorization only when workflow state is loaded and no active instance exists", async () => {
  mockRole = "head";
  mockUserId = "head-a";

  const view = await render(
    <ToastProvider>
      <CashRequestCard
        request={pendingCashRequest}
        bundle={emptyCashBundle}
        workflowState={null}
        workflowLoading
        onSaved={async () => {}}
      />
    </ToastProvider>,
  );
  // While workflow state is loading, do not flash legacy approval buttons
  expect(screen.queryByRole("button", { name: "Authorize request" })).toBeNull();

  await view.rerender(
    <ToastProvider>
      <CashRequestCard
        request={pendingCashRequest}
        bundle={emptyCashBundle}
        workflowState={null}
        workflowLoading={false}
        onSaved={async () => {}}
      />
    </ToastProvider>,
  );
  expect(
    screen.getByRole("button", { name: "Authorize request" }),
  ).toBeOnTheScreen();
  expect(
    screen.getByRole("button", { name: "Reject request" }),
  ).toBeOnTheScreen();
});
