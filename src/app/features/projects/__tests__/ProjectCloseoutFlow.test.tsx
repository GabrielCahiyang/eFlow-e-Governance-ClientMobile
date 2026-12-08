import { expect, jest, test } from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ProjectFinancialCloseoutSummaryCard } from "../ProjectFinancialCloseoutSummaryCard";
import { ProjectCloseoutStatusPanel } from "../ProjectCloseoutStatusPanel";
import { PendingProjectCompletionReviewsCard } from "../PendingProjectCompletionReviewsCard";
import { ProjectPublication } from "../../project-publication/ProjectPublication";
import {
  advanceWorkflowToken,
  fetchActiveEntityStates,
  fetchEntityApprovalJourney,
} from "../../../../core/web/app/features/workflows/services/workflowService";
import { fetchProjectCompletionReadiness } from "../../../../core/web/app/features/projects/services/projectLifecycleService";
import type { Project } from "../../../../core/web/app/features/projects/services/types";
import type { ProjectFinancialCloseoutSummary } from "../../../../core/web/app/features/project-setup/types";

let mockAuthProfile = {
  id: "acct-1",
  role: "accounting_staff",
  org_id: "office-1",
  is_active: true,
};

jest.mock("../../authentication", () => ({
  useAuth: () => ({ profile: mockAuthProfile }),
}));
jest.mock("../../../shared/confirm", () => ({
  confirmAction: jest.fn(async () => true),
}));
jest.mock("../../budget", () => ({ useOfficeFinanceUpdates: () => {} }));
jest.mock("../subscriptions", () => ({ netProjectUpdates: () => () => {} }));
jest.mock("../../../../platform/supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: mockAuthProfile.id } } },
      }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: () => ({
              maybeSingle: async () => ({
                data: {
                  id: "cert-99",
                  version: 2,
                  tx_hash:
                    "0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef",
                  sealed_at: "2026-12-08T02:30:00Z",
                },
                error: null,
              }),
            }),
          }),
        }),
      }),
    }),
  },
}));
jest.mock(
  "../../../../core/web/app/features/workflows/services/workflowService",
  () => ({
    WORKFLOWS_CHANGED_EVENT: "eflow:workflows-changed",
    fetchActiveEntityStates: jest.fn(async () => ({})),
    fetchEntityApprovalJourney: jest.fn(async () => null),
    advanceWorkflowToken: jest.fn(async () => ({
      instanceStatus: "in_progress",
    })),
  }),
);
jest.mock(
  "../../../../core/web/app/features/projects/services/projectLifecycleService",
  () => ({
    archiveCompletedProject: jest.fn(),
    completeProject: jest.fn(),
    fetchProjectCompletionReadiness: jest.fn(async () => ({
      projectId: "proj-close-1",
      title: "Road Patching Phase 2",
      status: "active",
      canComplete: true,
      requiresHeadCompletionReview: true,
      completionReviewStatus: "requested",
      blockers: [],
    })),
    requestProjectCompletionReview: jest.fn(),
    returnProjectCompletionReview: jest.fn(),
  }),
);

test("ProjectFinancialCloseoutSummaryCard displays centavo-exact reconciliation and per-source FY returns", async () => {
  const summary: ProjectFinancialCloseoutSummary = {
    projectId: "proj-1",
    projectTitle: "Drainage Upgrade",
    status: "completed",
    fundingNotRequired: false,
    activatedAt: "2026-10-01T01:00:00Z",
    completedAt: "2026-12-08T03:00:00Z",
    budgetBeforeActivation: 100000,
    supplementalBudgetAdded: 25000,
    totalCertifiedBudget: 125000,
    actualSpent: 98450.5,
    returnedToOfficeBudget: 26549.5,
    allocatedToTasks: 125000,
    unreturnedBalance: 0,
    unusedTaskAllocations: 0,
    taskCashReleased: 100000,
    taskCashReturned: 1549.5,
    outstandingAdvances: 0,
    isFullyReconciled: true,
    sources: [
      {
        sourceId: "src-1",
        partitionId: "part-1",
        name: "Capital Outlay",
        fiscalYear: 2026,
        budgetBeforeActivation: 100000,
        supplementalAdded: 25000,
        totalCertified: 125000,
        currentCertified: 98450.5,
        allocatedToTasks: 125000,
        actualSpent: 98450.5,
        returnedToOfficeBudget: 26549.5,
        unreturnedBalance: 0,
        unusedTaskAllocations: 0,
        lastReturnedAt: "2026-12-08T02:15:00Z",
        lastReturnedByName: "Head Santos",
      },
    ],
  };

  await render(
    <ProjectFinancialCloseoutSummaryCard summary={summary} mode="archive" />,
  );

  expect(
    screen.getByText("Financial closeout record (archived)"),
  ).toBeOnTheScreen();
  expect(screen.getByText("Reconciled · ₱0.00 unreturned")).toBeOnTheScreen();
  expect(
    screen.getByText(
      "Certified (₱125,000.00) = Actual spent (₱98,450.50) + Returned (₱26,549.50)",
    ),
  ).toBeOnTheScreen();
  expect(screen.getByText("Capital Outlay · FY 2026")).toBeOnTheScreen();
  expect(screen.getByText(/by Head Santos/)).toBeOnTheScreen();
  expect(
    screen.getByText(/Task cash advances settled: ₱100,000\.00 released/),
  ).toBeOnTheScreen();
});

test("ProjectCloseoutStatusPanel gives Accounting Staff token-first Approve and Return (without Reject) on project_closeout", async () => {
  mockAuthProfile = {
    id: "acct-1",
    role: "accounting_staff",
    org_id: "office-1",
    is_active: true,
  };
  jest.mocked(fetchEntityApprovalJourney).mockResolvedValueOnce(null);
  const onChanged = jest.fn(async () => {});
  const project = {
    id: "proj-close-wf",
    orgId: "office-1",
    title: "Waterline Extension",
    status: "active",
    completionReviewStatus: "requested",
    completionRequestedAt: "2026-12-08T01:00:00Z",
    completionRequestNote: "All pipes tested and documented.",
  } as Project;

  await render(
    <ProjectCloseoutStatusPanel
      project={project}
      canCloseout={false}
      isNonHeadProjectLead={false}
      onOpenCloseout={jest.fn()}
      onChanged={onChanged}
      workflowState={{
        instanceId: "inst-close-2",
        instanceStatus: "in_progress",
        workflowKey: "project_closeout_seal",
        workflowName: "Project Closeout & Seal",
        tokenId: "tok-acct-close",
        nodeId: "n1",
        nodeLabel: "Accounting Clearance",
        targetRoleKey: "accounting_staff",
        targetRoleLabel: "Accounting Staff",
        approvalPolicy: "any_one",
        approvalsRecorded: 0,
        approvalsRequired: 1,
        dueAt: "2026-12-10T09:00:00Z",
        canAct: true,
        canReturn: true,
        canReject: true,
        currentStepIndex: 1,
        totalSteps: 2,
        completedSteps: 0,
        currentAssignees: ["Maria Accounting"],
        nextNodeLabel: "Head Final Completion",
      }}
    />,
  );

  expect(screen.getByText("Project closeout review")).toBeOnTheScreen();
  expect(
    screen.getByText("Handover note: All pipes tested and documented."),
  ).toBeOnTheScreen();
  // Rejection is disabled for project_closeout even if server flags canReject
  expect(screen.queryByRole("button", { name: /^Reject$/ })).toBeNull();
  expect(screen.getByRole("button", { name: "Send back" })).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole("button", { name: "Approve" }));
  await waitFor(() =>
    expect(advanceWorkflowToken).toHaveBeenCalledWith(
      "tok-acct-close",
      "approve",
      "",
    ),
  );
  expect(onChanged).toHaveBeenCalled();
});

test("PendingProjectCompletionReviewsCard lists submitted projects and opens ProjectCloseoutSheet inline", async () => {
  mockAuthProfile = {
    id: "head-1",
    role: "head",
    org_id: "office-1",
    is_active: true,
  };
  jest.mocked(fetchActiveEntityStates).mockResolvedValueOnce({});
  const navigate = jest.fn();

  await render(
    <PendingProjectCompletionReviewsCard
      items={[
        {
          projectId: "proj-close-1",
          projectTitle: "Road Patching Phase 2",
          orgId: "office-1",
          projectLeadId: "lead-1",
          projectLeadName: "Engr. Reyes",
          requestedBy: "lead-1",
          requestedByName: "Engr. Reyes",
          requestedAt: "2026-12-08T01:30:00Z",
          note: "Completed ahead of schedule.",
          startDate: "2026-11-01",
          targetDate: "2026-12-15",
        },
      ]}
      navigate={navigate}
      onChanged={async () => {}}
    />,
  );

  expect(screen.getByText("Project completion reviews")).toBeOnTheScreen();
  expect(screen.getByText("Road Patching Phase 2")).toBeOnTheScreen();
  expect(
    screen.getByText("Handover note: Completed ahead of schedule."),
  ).toBeOnTheScreen();

  await fireEvent.press(
    screen.getByRole("button", {
      name: "Review and complete Road Patching Phase 2",
    }),
  );
  expect(
    await screen.findByText("Review project completion"),
  ).toBeOnTheScreen();
  expect(fetchProjectCompletionReadiness).toHaveBeenCalledWith("proj-close-1");
});

test("ProjectPublication renders a read-only Sealed on blockchain card for archived projects without signing actions", async () => {
  await render(<ProjectPublication projectId="archived-1" canPublish={false} />);

  expect(await screen.findByText("Sealed on blockchain")).toBeOnTheScreen();
  expect(screen.getByText("v2")).toBeOnTheScreen();
  expect(
    screen.getByRole("button", { name: "Open public record" }),
  ).toBeOnTheScreen();
  expect(
    screen.getByRole("button", { name: "View Amoy transaction" }),
  ).toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: /Seal on blockchain|View blockchain seal/ }),
  ).toBeNull();
});
