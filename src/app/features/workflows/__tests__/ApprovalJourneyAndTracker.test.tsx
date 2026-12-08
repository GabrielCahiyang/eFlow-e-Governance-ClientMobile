import { beforeEach, expect, jest, test } from "@jest/globals";
import { Appearance } from "react-native";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { AppearanceProvider } from "../../../components/ui/Appearance";
import { ApprovalJourneyStrip } from "../ApprovalJourneyStrip";
import { ApprovalStageBadgeButton } from "../ApprovalStageBadgeButton";
import type {
  WorkflowActiveEntityState,
  WorkflowApprovalJourney,
  WorkflowFinancialSettlementSummary,
} from "../../../../core/web/app/features/workflows/types";
import { fetchEntityApprovalJourney } from "../../../../core/web/app/features/workflows/services/workflowService";

jest.mock(
  "../../../../core/web/app/features/workflows/services/workflowService",
  () => ({
    WORKFLOWS_CHANGED_EVENT: "eflow:workflows-changed",
    fetchActiveEntityStates: jest.fn(),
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

function makeJourney(
  overrides: Partial<WorkflowApprovalJourney> = {},
): WorkflowApprovalJourney {
  return {
    instanceId: "inst-1",
    workflowKey: "task_review_flow",
    workflowName: "Task Review Flow",
    versionNumber: 2,
    entityType: "task_submission",
    entityId: "task-1",
    entityTitle: "Prepare Q4 Report",
    status: "in_progress",
    requesterId: "user-req",
    requesterName: "Ana Santos",
    startedAt: "2026-11-18T01:30:00Z",
    completedAt: null,
    startLabel: "Work submitted",
    terminalLabel: "Approved",
    currentStepIndex: 1,
    totalSteps: 1,
    completedSteps: 0,
    stages: [
      {
        stepNumber: 1,
        nodeId: "node-1",
        label: "Office Head Review",
        targetRoleKey: "head",
        targetRoleLabel: "Office Head",
        approvalPolicy: "any_one",
        slaHours: 24,
        status: "active",
        tokenId: "tok-1",
        enteredAt: "2026-11-18T01:30:00Z",
        dueAt: "2026-11-19T01:30:00Z",
        approvalsRecorded: 0,
        approvalsRequired: 1,
        canAct: true,
        canReturn: true,
        canReject: false,
        assignees: [
          {
            userId: "head-1",
            fullName: "Marco Reyes",
            roleKey: "head",
            roleLabel: "Office Head",
            hasApproved: false,
          },
        ],
        sodEscalation: null,
        decision: null,
      },
    ],
    logs: [
      {
        id: "log-1",
        nodeId: "node-start",
        nodeLabel: "Work submitted",
        action: "start",
        actorName: "Ana Santos",
        actorRoleLabel: "Member",
        remarks: "",
        actedAt: "2026-11-18T01:30:00Z",
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(fetchEntityApprovalJourney).mockResolvedValue(null);
});

test("1-stage journey hides financial clearance when unfunded and opens read-only tracker sheet", async () => {
  const journey = makeJourney();
  jest.mocked(fetchEntityApprovalJourney).mockResolvedValue(journey);
  const unfunded: WorkflowFinancialSettlementSummary = {
    hasFinancialActivity: false,
    state: "not_applicable",
    message: "No financial activity.",
  };

  await render(
    <ApprovalJourneyStrip
      entityType="task_submission"
      entityId="task-1"
      journey={journey}
      financialSettlement={unfunded}
    />,
  );

  expect(screen.getByText("APPROVAL PROGRESS")).toBeOnTheScreen();
  expect(screen.queryByText("APPROVAL & FINANCIAL CLEARANCE")).toBeNull();
  expect(screen.queryByText("Accounting settlement")).toBeNull();
  expect(screen.getByText("Pending approval")).toBeOnTheScreen();
  expect(
    screen.getByText("Office Head Review — Waiting on Marco Reyes"),
  ).toBeOnTheScreen();
  // Manila time (+08:00): 2026-11-19T01:30:00Z -> 11/19/2026, 09:30 AM
  expect(
    screen.getByText(/Final step before Approved · Due 11\/19\/2026, 09:30 AM/),
  ).toBeOnTheScreen();

  await fireEvent.press(
    screen.getByRole("button", {
      name: "View approval progress for Prepare Q4 Report",
    }),
  );

  expect(await screen.findByText("Approval progress")).toBeOnTheScreen();
  expect(screen.getByText("Stage 1 of 1 in progress")).toBeOnTheScreen();
  expect(screen.getByText("0/1 done")).toBeOnTheScreen();
  expect(screen.getByText("WAITING ON")).toBeOnTheScreen();
  expect(screen.getByText("Marco Reyes")).toBeOnTheScreen();
  expect(screen.queryByText("Accounting settlement")).toBeNull();
});

test("3-stage quorum flow displays quorum counts, SoD auto-escalation/dedup, finance settlement, and expandable activity log", async () => {
  const journey = makeJourney({
    currentStepIndex: 2,
    totalSteps: 3,
    completedSteps: 1,
    stages: [
      {
        stepNumber: 1,
        nodeId: "node-1",
        label: "Project Lead Review",
        targetRoleKey: "project_lead",
        targetRoleLabel: "Project Lead",
        approvalPolicy: "any_one",
        slaHours: 12,
        status: "escalated_skip",
        tokenId: null,
        enteredAt: "2026-11-18T01:30:00Z",
        dueAt: null,
        approvalsRecorded: 1,
        approvalsRequired: 1,
        canAct: false,
        canReturn: false,
        canReject: false,
        assignees: [],
        sodEscalation: {
          mode: "auto",
          triggered: true,
          deduped: true,
          fromRoleLabel: "Project Lead",
          toRoleLabel: "Office Head",
          note: "Auto-satisfied via earlier SoD escalation.",
        },
        decision: null,
      },
      {
        stepNumber: 2,
        nodeId: "node-2",
        label: "Committee Quorum Check",
        targetRoleKey: "finance_committee",
        targetRoleLabel: "Finance Committee",
        approvalPolicy: "all_in_scope",
        slaHours: 48,
        status: "active",
        tokenId: "tok-2",
        enteredAt: "2026-11-18T02:00:00Z",
        dueAt: "2026-11-20T02:00:00Z",
        approvalsRecorded: 1,
        approvalsRequired: 2,
        canAct: true,
        canReturn: true,
        canReject: true,
        assignees: [
          {
            userId: "com-1",
            fullName: "Elena Cruz",
            roleKey: "finance_committee",
            roleLabel: "Finance Committee",
            hasApproved: true,
          },
          {
            userId: "com-2",
            fullName: "Diego Lim",
            roleKey: "finance_committee",
            roleLabel: "Finance Committee",
            hasApproved: false,
          },
        ],
        sodEscalation: {
          mode: "auto",
          triggered: true,
          deduped: false,
          fromRoleLabel: "Project Lead",
          toRoleLabel: "Finance Committee",
          note: "",
        },
        decision: null,
      },
      {
        stepNumber: 3,
        nodeId: "node-3",
        label: "Office Head Seal",
        targetRoleKey: "head",
        targetRoleLabel: "Office Head",
        approvalPolicy: "any_one",
        slaHours: 24,
        status: "upcoming",
        tokenId: null,
        enteredAt: null,
        dueAt: null,
        approvalsRecorded: 0,
        approvalsRequired: 1,
        canAct: false,
        canReturn: false,
        canReject: false,
        assignees: [
          {
            userId: "head-1",
            fullName: "Marco Reyes",
            roleKey: "head",
            roleLabel: "Office Head",
            hasApproved: false,
          },
        ],
        sodEscalation: null,
        decision: null,
      },
    ],
    logs: [
      {
        id: "log-1",
        nodeId: "node-start",
        nodeLabel: "Work submitted",
        action: "start",
        actorName: "Ana Santos",
        actorRoleLabel: "Member",
        remarks: "",
        actedAt: "2026-11-18T01:30:00Z",
      },
      {
        id: "log-2",
        nodeId: "node-2",
        nodeLabel: "Committee Quorum Check",
        action: "approve",
        actorName: "Elena Cruz",
        actorRoleLabel: "Finance Committee",
        remarks: "Invoices verified.",
        actedAt: "2026-11-18T04:00:00Z",
      },
    ],
  });
  jest.mocked(fetchEntityApprovalJourney).mockResolvedValue(journey);
  const funded: WorkflowFinancialSettlementSummary = {
    hasFinancialActivity: true,
    state: "pending_accounting",
    message: "Liquidation package awaiting Accounting review.",
  };

  await render(
    <ApprovalJourneyStrip
      entityType="task_submission"
      entityId="task-1"
      journey={journey}
      financialSettlement={funded}
    />,
  );

  expect(screen.getByText("APPROVAL & FINANCIAL CLEARANCE")).toBeOnTheScreen();
  expect(screen.getByText("Stage 2 of 3")).toBeOnTheScreen();
  expect(screen.getByText("Escalated")).toBeOnTheScreen();
  expect(screen.getByText("Accounting settlement")).toBeOnTheScreen();
  expect(screen.getByText("Pending Accounting")).toBeOnTheScreen();

  await fireEvent.press(
    screen.getByRole("button", {
      name: "View approval progress for Prepare Q4 Report",
    }),
  );

  expect(await screen.findByText("1/2 approved")).toBeOnTheScreen();
  expect(screen.getByText("Auto-satisfied")).toBeOnTheScreen();
  expect(
    screen.getByText(
      "Auto-escalated: Project Lead → Finance Committee (Separation of Duties)",
    ),
  ).toBeOnTheScreen();
  expect(screen.getByText("· All required")).toBeOnTheScreen();
  expect(screen.getByText("Up next")).toBeOnTheScreen();
  expect(
    screen.getByText("Liquidation package awaiting Accounting review."),
  ).toBeOnTheScreen();

  // Expand collapsible activity log
  await fireEvent.press(
    screen.getByRole("button", { name: "Approval activity log (2)" }),
  );
  expect(await screen.findByText(/Invoices verified\./)).toBeOnTheScreen();
});

test("4+ stage flow switches to compact numbered stage rail and renders cleanly in dark mode", async () => {
  const spy = jest.spyOn(Appearance, "getColorScheme").mockReturnValue("dark");
  const journey = makeJourney({
    totalSteps: 4,
    currentStepIndex: 2,
    completedSteps: 1,
    stages: [1, 2, 3, 4].map((step) => ({
      stepNumber: step,
      nodeId: `node-${step}`,
      label: `Stage ${step}`,
      targetRoleKey: "head",
      targetRoleLabel: "Approver",
      approvalPolicy: "any_one" as const,
      slaHours: 12,
      status:
        step === 1
          ? ("completed" as const)
          : step === 2
            ? ("active" as const)
            : ("upcoming" as const),
      tokenId: step === 2 ? "tok-2" : null,
      enteredAt: null,
      dueAt: null,
      approvalsRecorded: step === 1 ? 1 : 0,
      approvalsRequired: 1,
      canAct: step === 2,
      canReturn: true,
      canReject: false,
      assignees: [],
      sodEscalation: null,
      decision: null,
    })),
  });

  try {
    await render(
      <AppearanceProvider>
        <ApprovalJourneyStrip
          entityType="task_submission"
          entityId="task-1"
          journey={journey}
          compact
        />
      </AppearanceProvider>,
    );

    expect(screen.getByLabelText("4 approval stages")).toBeOnTheScreen();
    expect(screen.getByText("Stage 2 of 4")).toBeOnTheScreen();
    expect(screen.getByText(/\+1 more stage/)).toBeOnTheScreen();
  } finally {
    spy.mockRestore();
  }
});

test("ApprovalStageBadgeButton returns null without instanceId and opens tracker sheet on press", async () => {
  const emptyView = await render(
    <ApprovalStageBadgeButton
      entityType="petty_cash_request"
      entityId="req-1"
      workflowState={null}
    />,
  );
  expect(emptyView.toJSON()).toBeNull();
  await emptyView.unmount();

  const state: WorkflowActiveEntityState = {
    instanceId: "inst-cash",
    workflowKey: "cash_advance_approval",
    workflowName: "Cash Advance Approval",
    instanceStatus: "in_progress",
    tokenId: "tok-cash",
    nodeId: "node-1",
    nodeLabel: "Leader Endorsement",
    targetRoleKey: "project_lead",
    targetRoleLabel: "Project Lead",
    approvalPolicy: "any_one",
    approvalsRecorded: 0,
    approvalsRequired: 1,
    dueAt: null,
    canAct: true,
    canReturn: true,
    canReject: true,
    currentStepIndex: 1,
    totalSteps: 2,
    completedSteps: 0,
    currentAssignees: ["Marco Reyes"],
    nextNodeLabel: "Office Head Approval",
    nextRoleLabel: "Office Head",
    nextAssignees: ["Lina Cruz"],
  };

  jest
    .mocked(fetchEntityApprovalJourney)
    .mockResolvedValue(makeJourney({ instanceId: "inst-cash", entityId: "req-1" }));

  const stopPropagation = jest.fn();
  await render(
    <ApprovalStageBadgeButton
      entityType="petty_cash_request"
      entityId="req-1"
      entityTitle="Office Supplies Cash Advance"
      workflowState={state}
    />,
  );

  const badge = screen.getByRole("button", {
    name: /Stage 1\/2 · Leader Endorsement/,
  });
  await fireEvent.press(badge, { stopPropagation });

  expect(stopPropagation).toHaveBeenCalledTimes(1);
  await waitFor(() =>
    expect(fetchEntityApprovalJourney).toHaveBeenCalledWith(
      "petty_cash_request",
      "req-1",
    ),
  );
  expect(await screen.findByText("Approval progress")).toBeOnTheScreen();
});
