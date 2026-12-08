import { beforeEach, expect, jest, test } from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ToastProvider } from "../../../components/ui/Toast";
import { ProjectFundingCertificationsCard } from "../ProjectFundingCertificationsCard";
import type { PendingFundingCertification } from "../../../../core/web/app/features/project-setup/types";
import type { WorkflowActiveEntityState } from "../../../../core/web/app/features/workflows/types";

let mockProfile = {
  id: "accountant-1",
  role: "accounting_staff",
  org_id: "office-a",
  is_active: true,
};

const mockRpc = jest.fn<
  (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
>();
const mockAdvanceWorkflowToken = jest.fn(
  async (_tokenId: string, _action: string, _remarks: string) => ({
    instanceId: "inst-pf-1",
    status: "completed" as const,
  }),
);
const mockFetchActiveEntityStates = jest.fn(
  async () => ({} as Record<string, WorkflowActiveEntityState>),
);
const mockConfirmAction = jest.fn(async () => true);

jest.mock("../../../../platform/supabase", () => ({
  supabase: {
    rpc: (fn: string, args?: Record<string, unknown>) => mockRpc(fn, args),
    removeChannel: jest.fn(),
  },
}));

jest.mock("../../../shared/confirm", () => ({
  confirmAction: (...args: unknown[]) => mockConfirmAction(...(args as [])),
}));

jest.mock("../../authentication", () => ({
  useAuth: () => ({
    profile: mockProfile,
    organization: { id: "office-a", name: "Engineering Office" },
    can: () => true,
  }),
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
    fetchActiveEntityStates: () => mockFetchActiveEntityStates(),
    fetchEntityApprovalJourney: jest.fn(async () => null),
    resubmitWorkflowInstance: jest.fn(async () => ({})),
  }),
);

const pendingCertification: PendingFundingCertification = {
  id: "fr-1",
  projectId: "proj-1",
  projectTitle: "Drainage Desilting Phase II",
  projectScope: "Clear main arterial canals.",
  projectStatus: "planning",
  publicationState: "draft",
  orgId: "office-a",
  requestedBy: "head-1",
  requestedByName: "Head Santos",
  headApprovedBy: "head-1",
  headApprovedByName: "Head Santos",
  headApprovedAt: "2026-12-08T01:00:00Z",
  reason: "Required prior to monsoon season.",
  status: "pending_accounting",
  createdAt: "2026-12-08T00:30:00Z",
  totalAmount: 150000,
  lines: [
    {
      partitionId: "part-1",
      sourceName: "Infrastructure Maintenance",
      fiscalYear: 2026,
      amount: 100000,
      available: 220000,
    },
    {
      partitionId: "part-2",
      sourceName: "Equipment Rental",
      fiscalYear: 2026,
      amount: 50000,
      available: 40000,
    },
  ],
  workflowTokenId: "tok-pf-1",
  workflowStageLabel: "Accounting Certification",
  workflowRoleLabel: "Accounting Staff",
  workflowDueAt: "2026-12-09T09:00:00Z",
  canActWorkflow: true,
  canEndorse: false,
  canCertify: true,
};

const activeFundingWorkflow: WorkflowActiveEntityState = {
  instanceId: "inst-pf-1",
  workflowKey: "project_funding_v2",
  workflowName: "Project Funding Approval",
  instanceStatus: "in_progress",
  tokenId: "tok-pf-1",
  nodeId: "node-acct",
  nodeLabel: "Accounting Certification",
  targetRoleKey: "accounting_staff",
  targetRoleLabel: "Accounting Staff",
  approvalPolicy: "all_in_scope",
  approvalsRecorded: 1,
  approvalsRequired: 2,
  dueAt: "2026-12-09T09:00:00Z",
  canAct: true,
  canReturn: true,
  canReject: true,
  currentStepIndex: 2,
  totalSteps: 2,
  completedSteps: 1,
};

beforeEach(() => {
  mockProfile = {
    id: "accountant-1",
    role: "accounting_staff",
    org_id: "office-a",
    is_active: true,
  };
  mockRpc.mockReset();
  mockRpc.mockResolvedValue({ data: null, error: null });
  mockAdvanceWorkflowToken.mockClear();
  mockFetchActiveEntityStates.mockReset();
  mockFetchActiveEntityStates.mockResolvedValue({});
  mockConfirmAction.mockClear();
  mockConfirmAction.mockResolvedValue(true);
});

test("Accounting Staff inspects per-line FY balances, quorum, SLA and certifies via advanceWorkflowToken", async () => {
  mockFetchActiveEntityStates.mockResolvedValue({
    "fr-1": activeFundingWorkflow,
  });
  const onChanged = jest.fn(async () => {});
  const onOpenProject = jest.fn();

  await render(
    <ToastProvider>
      <ProjectFundingCertificationsCard
        items={[pendingCertification]}
        onChanged={onChanged}
        onOpenProject={onOpenProject}
      />
    </ToastProvider>,
  );

  expect(
    await screen.findByText("Stage 2/2 · Accounting Certification"),
  ).toBeOnTheScreen();
  expect(screen.getByText("1 of 2 approved")).toBeOnTheScreen();
  expect(screen.getByText(/Due 12\/09\/2026/)).toBeOnTheScreen();
  expect(screen.getByText("₱150,000.00")).toBeOnTheScreen();
  expect(screen.getByText("FY 2026 · Infrastructure Maintenance")).toBeOnTheScreen();
  expect(screen.getByText("₱220,000.00 available")).toBeOnTheScreen();
  expect(screen.getByText("₱40,000.00 available · Insufficient")).toBeOnTheScreen();

  await fireEvent.press(
    screen.getByRole("button", { name: "Open project Drainage Desilting Phase II" }),
  );
  expect(onOpenProject).toHaveBeenCalledWith("proj-1", "Drainage Desilting Phase II");

  await fireEvent.press(
    screen.getByRole("button", {
      name: "Certify & reserve funds for Drainage Desilting Phase II",
    }),
  );

  await waitFor(() => {
    expect(mockAdvanceWorkflowToken).toHaveBeenCalledWith(
      "tok-pf-1",
      "approve",
      "Certified fund availability",
    );
  });
  expect(mockRpc).not.toHaveBeenCalledWith("certify_project_funding", expect.anything());
  expect(onChanged).toHaveBeenCalledTimes(1);
});

test("Return validates required reason and advances workflow token with return action", async () => {
  mockFetchActiveEntityStates.mockResolvedValue({
    "fr-1": activeFundingWorkflow,
  });
  const onChanged = jest.fn(async () => {});

  await render(
    <ToastProvider>
      <ProjectFundingCertificationsCard
        items={[pendingCertification]}
        onChanged={onChanged}
      />
    </ToastProvider>,
  );

  await fireEvent.press(
    await screen.findByRole("button", {
      name: "Return funding for Drainage Desilting Phase II",
    }),
  );
  await fireEvent.press(
    screen.getByRole("button", { name: "Return for revision" }),
  );
  expect(
    screen.getByText("Add a short note before sending back or rejecting."),
  ).toBeOnTheScreen();
  expect(mockAdvanceWorkflowToken).not.toHaveBeenCalled();

  await fireEvent.changeText(
    screen.getByLabelText(/Revision reason/),
    "Equipment rental exceeds available line balance",
  );
  await fireEvent.press(
    screen.getByRole("button", { name: "Return for revision" }),
  );

  await waitFor(() => {
    expect(mockAdvanceWorkflowToken).toHaveBeenCalledWith(
      "tok-pf-1",
      "return",
      "Equipment rental exceeds available line balance",
    );
  });
  expect(onChanged).toHaveBeenCalledTimes(1);
});

test("Legacy Head endorsement routes to decide_project_funding and maker-checker blocks self-certification", async () => {
  mockProfile = {
    id: "head-1",
    role: "head",
    org_id: "office-a",
    is_active: true,
  };
  const onChanged = jest.fn(async () => {});

  const legacyHeadItem: PendingFundingCertification = {
    ...pendingCertification,
    id: "fr-head",
    status: "pending",
    workflowTokenId: null,
    workflowStageLabel: null,
    workflowRoleLabel: null,
    workflowDueAt: null,
    canActWorkflow: false,
    canEndorse: true,
    canCertify: false,
  };

  const view = await render(
    <ToastProvider>
      <ProjectFundingCertificationsCard
        items={[legacyHeadItem]}
        onChanged={onChanged}
      />
    </ToastProvider>,
  );

  await fireEvent.press(
    screen.getByRole("button", {
      name: "Endorse for Accounting for Drainage Desilting Phase II",
    }),
  );
  await waitFor(() => {
    expect(mockRpc).toHaveBeenCalledWith("decide_project_funding", {
      p_request: "fr-head",
      p_approve: true,
      p_reason: "Endorsed for Accounting certification",
    });
  });

  // Maker-checker self-certification safeguard when Head submitted/endorsed and now pending_accounting
  const selfBlockedItem: PendingFundingCertification = {
    ...legacyHeadItem,
    id: "fr-sod",
    status: "pending_accounting",
    canEndorse: false,
    canCertify: false,
  };
  await view.rerender(
    <ToastProvider>
      <ProjectFundingCertificationsCard
        items={[selfBlockedItem]}
        onChanged={onChanged}
      />
    </ToastProvider>,
  );

  expect(
    screen.getByText(/Maker-checker safeguard: you cannot certify a funding request you submitted or endorsed/i),
  ).toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: /Certify & reserve funds/ }),
  ).toBeNull();
  expect(
    screen.queryByRole("button", { name: /Endorse for Accounting/ }),
  ).toBeNull();

  // Admin read-only: even if canCertify is true, Admin sees zero action buttons
  mockProfile = {
    id: "admin-1",
    role: "admin",
    org_id: "office-a",
    is_active: true,
  };
  await view.rerender(
    <ToastProvider>
      <ProjectFundingCertificationsCard
        items={[pendingCertification]}
        onChanged={onChanged}
      />
    </ToastProvider>,
  );
  expect(
    screen.queryByRole("button", { name: /Certify & reserve funds/ }),
  ).toBeNull();
});

test("live workflow canAct=false suppresses action buttons even when snapshot flags look stale", async () => {
  mockFetchActiveEntityStates.mockResolvedValue({
    "fr-1": {
      ...activeFundingWorkflow,
      tokenId: null,
      canAct: false,
      canReturn: false,
      canReject: false,
    },
  });

  await render(
    <ToastProvider>
      <ProjectFundingCertificationsCard
        items={[{ ...pendingCertification, canActWorkflow: true, canCertify: true }]}
        onChanged={async () => {}}
      />
    </ToastProvider>,
  );

  expect(
    await screen.findByText("Stage 2/2 · Accounting Certification"),
  ).toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: /Certify & reserve funds/ }),
  ).toBeNull();
  expect(
    screen.queryByRole("button", { name: /Return funding/ }),
  ).toBeNull();
});
