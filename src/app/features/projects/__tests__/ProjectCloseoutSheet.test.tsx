import { expect, jest, test } from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ProjectCloseoutSheet } from "../ProjectCloseoutSheet";
import {
  archiveCompletedProject,
  completeProject,
  fetchProjectCompletionReadiness,
  requestProjectCompletionReview,
  returnProjectCompletionReview,
} from "../../../../core/web/app/features/projects/services/projectLifecycleService";
import {
  fetchActiveEntityStates,
  fetchEntityApprovalJourney,
} from "../../../../core/web/app/features/workflows/services/workflowService";
import type { Project } from "../../../../core/web/app/features/projects/services/types";

jest.mock("../../budget", () => ({ useOfficeFinanceUpdates: () => {} }));
jest.mock("../subscriptions", () => ({ netProjectUpdates: () => () => {} }));
jest.mock("../../../../platform/supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: "head" } } },
      }),
    },
  },
}));
jest.mock(
  "../../../../core/web/app/features/workflows/services/workflowService",
  () => ({
    WORKFLOWS_CHANGED_EVENT: "eflow:workflows-changed",
    fetchActiveEntityStates: jest.fn(async () => ({})),
    fetchEntityApprovalJourney: jest.fn(async () => null),
    advanceWorkflowToken: jest.fn(),
  }),
);
jest.mock(
  "../../../../core/web/app/features/projects/services/projectLifecycleService",
  () => ({
    archiveCompletedProject: jest.fn(),
    completeProject: jest.fn(),
    fetchProjectCompletionReadiness: jest.fn(),
    requestProjectCompletionReview: jest.fn(),
    returnProjectCompletionReview: jest.fn(),
  }),
);

test("completion rechecks the server before writing and shows the current financial blocker", async () => {
  const project = {
    id: "project-a",
    orgId: "office",
    title: "Training",
    status: "active",
  } as Project;
  const ready = {
    projectId: project.id,
    title: project.title,
    status: project.status,
    canComplete: true,
    blockers: [],
  };
  jest.mocked(fetchProjectCompletionReadiness).mockResolvedValue(ready);
  const onClose = jest.fn();
  await render(
    <ProjectCloseoutSheet
      project={project}
      actor="head"
      mode="complete"
      navigate={jest.fn()}
      onOpenFunding={jest.fn()}
      onClose={onClose}
      onSaved={async () => {}}
    />,
  );
  expect(
    await screen.findByText("All completion checks passed."),
  ).toBeOnTheScreen();
  jest.mocked(fetchProjectCompletionReadiness).mockResolvedValue({
    ...ready,
    canComplete: false,
    blockers: [
      {
        kind: "cash",
        id: "cash-a",
        title: "Settle cash",
        status: "open",
        detail: "Accounting must settle this advance.",
      },
    ],
  });
  await fireEvent.press(
    screen.getByRole("button", { name: "Confirm completion" }),
  );
  expect(await screen.findByText("Settle cash")).toBeOnTheScreen();
  expect(completeProject).not.toHaveBeenCalled();
  expect(archiveCompletedProject).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

test("non-Head Project Lead can submit handover even while unreturned project funding awaits Office Head", async () => {
  const project = {
    id: "project-lead-1",
    orgId: "office",
    title: "Barangay Solar Lights",
    status: "active",
    projectLeadId: "head",
  } as Project;
  jest.mocked(fetchProjectCompletionReadiness).mockResolvedValue({
    projectId: project.id,
    title: project.title,
    status: "active",
    canComplete: false,
    unreturnedProjectFunding: 12500,
    canRequestCompletionReview: true,
    completionReviewStatus: "none",
    blockers: [
      {
        kind: "funding",
        id: project.id,
        title: "Unreturned project funding",
        status: "unreturned_project_funding",
        detail: "Return remaining funds to Office Budget.",
        amount: 12500,
      },
    ],
  });
  jest
    .mocked(requestProjectCompletionReview)
    .mockResolvedValue({
      projectId: project.id,
      title: project.title,
      status: "active",
      canComplete: false,
      completionReviewStatus: "requested",
      blockers: [],
    });

  await render(
    <ProjectCloseoutSheet
      project={project}
      actor="head"
      actorRole="lead"
      mode="complete"
      navigate={jest.fn()}
      onOpenFunding={jest.fn()}
      onClose={jest.fn()}
      onSaved={async () => {}}
    />,
  );

  expect(
    await screen.findByText(/Office Budget return pending Office Head closeout/),
  ).toBeOnTheScreen();
  expect(screen.getByText(/₱12,500\.00/)).toBeOnTheScreen();

  await fireEvent.changeText(
    screen.getByLabelText("Handover summary for Office Head (optional)"),
    "All 20 solar poles installed and inspected.",
  );
  await fireEvent.press(
    screen.getByRole("button", { name: "Submit for Head review" }),
  );

  await waitFor(() =>
    expect(requestProjectCompletionReview).toHaveBeenCalledWith(
      project.id,
      "All 20 solar poles installed and inspected.",
    ),
  );
  expect(completeProject).not.toHaveBeenCalled();
});

test("Office Head submits Stage-1 closeout clearance when requiresCloseoutApprovalFlow is true", async () => {
  const project = {
    id: "project-stage1",
    orgId: "office",
    title: "Market Drainage Rehab",
    status: "active",
  } as Project;
  jest.mocked(fetchProjectCompletionReadiness).mockResolvedValue({
    projectId: project.id,
    title: project.title,
    status: "active",
    canComplete: false,
    requiresCloseoutApprovalFlow: true,
    closeoutStage1Label: "Accounting Clearance",
    canRequestCompletionReview: true,
    completionReviewStatus: "none",
    blockers: [],
  });
  jest.mocked(requestProjectCompletionReview).mockResolvedValue({
    projectId: project.id,
    title: project.title,
    status: "active",
    canComplete: false,
    completionReviewStatus: "requested",
    blockers: [],
  });

  await render(
    <ProjectCloseoutSheet
      project={project}
      actor="head"
      actorRole="head"
      mode="complete"
      navigate={jest.fn()}
      onOpenFunding={jest.fn()}
      onClose={jest.fn()}
      onSaved={async () => {}}
    />,
  );

  const submitBtn = await screen.findByRole("button", {
    name: "Submit for Accounting Clearance",
  });
  expect(screen.queryByRole("button", { name: "Confirm completion" })).toBeNull();
  await fireEvent.press(submitBtn);
  await waitFor(() =>
    expect(requestProjectCompletionReview).toHaveBeenCalledWith(
      project.id,
      "",
    ),
  );
});

test("waiting on an active project_closeout workflow stage disables final completion and shows assignee notice", async () => {
  const project = {
    id: "project-wait-wf",
    orgId: "office",
    title: "Clinic Renovation",
    status: "active",
    completionReviewStatus: "requested",
  } as Project;
  jest.mocked(fetchProjectCompletionReadiness).mockResolvedValue({
    projectId: project.id,
    title: project.title,
    status: "active",
    canComplete: true,
    requiresHeadCompletionReview: true,
    completionReviewStatus: "requested",
    completionRequestedByName: "Engr. Paolo Cruz",
    completionRequestedAt: "2026-12-08T01:00:00Z",
    completionRequestNote: "Punchlist cleared.",
    blockers: [],
  });
  jest.mocked(fetchActiveEntityStates).mockResolvedValueOnce({
    [project.id]: {
      instanceId: "inst-close-1",
      instanceStatus: "in_progress",
      workflowKey: "project_closeout_seal",
      workflowName: "Project Closeout & Seal",
      tokenId: null,
      nodeId: "n1",
      nodeLabel: "Accounting Clearance",
      targetRoleKey: "accounting_staff",
      targetRoleLabel: "Accounting Staff",
      approvalPolicy: "any_one",
      approvalsRecorded: 0,
      approvalsRequired: 1,
      dueAt: null,
      canAct: false,
      canReturn: false,
      canReject: false,
      currentStepIndex: 1,
      totalSteps: 2,
      completedSteps: 0,
      currentAssignees: ["Maria Accounting"],
      nextNodeLabel: "Head Final Completion",
    },
  });
  jest.mocked(fetchEntityApprovalJourney).mockResolvedValueOnce(null);

  await render(
    <ProjectCloseoutSheet
      project={project}
      actor="head"
      actorRole="head"
      mode="complete"
      navigate={jest.fn()}
      onOpenFunding={jest.fn()}
      onClose={jest.fn()}
      onSaved={async () => {}}
    />,
  );

  expect(
    await screen.findByText(
      /Currently awaiting Accounting Clearance \(Maria Accounting\)/,
    ),
  ).toBeOnTheScreen();
  const approveBtn = screen.getByRole("button", {
    name: "Approve & mark complete",
  });
  expect(approveBtn).toBeDisabled();
});

test("Head reviewing Lead submission can return for changes with required feedback or complete unfunded project cleanly", async () => {
  const project = {
    id: "project-unfunded",
    orgId: "office",
    title: "Volunteer Tree Planting",
    status: "active",
    completionReviewStatus: "requested",
  } as Project;
  jest.mocked(fetchProjectCompletionReadiness).mockResolvedValue({
    projectId: project.id,
    title: project.title,
    status: "active",
    canComplete: true,
    hasProjectFinancialActivity: false,
    requiresHeadCompletionReview: true,
    completionReviewStatus: "requested",
    completionRequestedByName: "Liza Tan",
    financialCloseoutSummary: {
      projectId: project.id,
      projectTitle: project.title,
      status: "active",
      fundingNotRequired: true,
      budgetBeforeActivation: 0,
      supplementalBudgetAdded: 0,
      totalCertifiedBudget: 0,
      actualSpent: 0,
      returnedToOfficeBudget: 0,
      allocatedToTasks: 0,
      unreturnedBalance: 0,
      unusedTaskAllocations: 0,
      taskCashReleased: 0,
      taskCashReturned: 0,
      outstandingAdvances: 0,
      isFullyReconciled: true,
      sources: [],
    },
    blockers: [],
  });
  jest.mocked(returnProjectCompletionReview).mockResolvedValue({
    projectId: project.id,
    title: project.title,
    status: "active",
    canComplete: false,
    completionReviewStatus: "changes_requested",
    blockers: [],
  });

  await render(
    <ProjectCloseoutSheet
      project={project}
      actor="head"
      actorRole="head"
      mode="complete"
      navigate={jest.fn()}
      onOpenFunding={jest.fn()}
      onClose={jest.fn()}
      onSaved={async () => {}}
    />,
  );

  expect(
    await screen.findByText("No Office Budget required"),
  ).toBeOnTheScreen();
  expect(
    screen.getByText(/operated without Office Budget funding/),
  ).toBeOnTheScreen();

  await fireEvent.press(
    screen.getByRole("button", { name: "Request changes" }),
  );
  const sendBtn = screen.getByRole("button", { name: "Send change request" });
  expect(sendBtn).toBeDisabled();

  await fireEvent.changeText(
    screen.getByPlaceholderText(
      /Explain what needs to be reviewed or corrected/,
    ),
    "Attach the final barangay photo documentation.",
  );
  await fireEvent.press(sendBtn);
  await waitFor(() =>
    expect(returnProjectCompletionReview).toHaveBeenCalledWith(
      project.id,
      "Attach the final barangay photo documentation.",
    ),
  );
});
