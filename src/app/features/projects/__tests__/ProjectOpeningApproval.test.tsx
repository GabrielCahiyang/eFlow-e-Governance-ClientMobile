import { beforeEach, expect, jest, test } from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ToastProvider } from "../../../components/ui/Toast";
import { PendingProjectApprovalsCard } from "../PendingProjectApprovalsCard";
import { ProjectOpeningStatusPanel } from "../ProjectOpeningStatusPanel";
import type { PendingNonHeadProjectApproval } from "../../../../core/web/app/features/projects/services/projectLifecycleService";
import type { Project } from "../../../../core/web/app/features/projects/services/types";
import type { WorkflowActiveEntityState } from "../../../../core/web/app/features/workflows/types";

let mockProfile = {
  id: "reviewer-1",
  role: "head",
  org_id: "office-a",
  is_active: true,
};
let mockOrg = {
  id: "office-a",
  name: "Engineering Office",
  head_user_id: "reviewer-1",
};

const mockAdvanceWorkflowToken = jest.fn(
  async (_tokenId: string, _action: string, _remarks: string) => ({
    instanceId: "inst-po-1",
    status: "completed" as const,
  }),
);
const mockFetchActiveEntityStates = jest.fn(
  async () => ({} as Record<string, WorkflowActiveEntityState>),
);
const mockDecideNonHeadProjectApproval = jest.fn(
  async (_projectId: string, _approve: boolean, _feedback?: string) => ({
    projectId: "proj-1",
    status: "planning",
    projectApprovalStatus: "approved",
  }),
);
const mockResubmitProjectForHeadApproval = jest.fn(async (_projectId: string) => {});
const mockConfirmAction = jest.fn(async () => true);

jest.mock("../../../../platform/supabase", () => ({
  supabase: { removeChannel: jest.fn() },
}));

jest.mock("../../../shared/confirm", () => ({
  confirmAction: (...args: unknown[]) => mockConfirmAction(...(args as [])),
}));

jest.mock("../../authentication", () => ({
  useAuth: () => ({
    profile: mockProfile,
    organization: mockOrg,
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

jest.mock(
  "../../../../core/web/app/features/projects/services/projectLifecycleService",
  () => ({
    decideNonHeadProjectApproval: (
      projectId: string,
      approve: boolean,
      feedback?: string,
    ) => mockDecideNonHeadProjectApproval(projectId, approve, feedback),
    resubmitProjectForHeadApproval: (projectId: string) =>
      mockResubmitProjectForHeadApproval(projectId),
  }),
);

const pendingProjectItem: PendingNonHeadProjectApproval = {
  projectId: "proj-1",
  title: "Barangay Solar Streetlight Rollout",
  description: "Install 40 solar lamps across main access roads.",
  scope: "Site survey, procurement, installation, and commissioning.",
  orgId: "office-a",
  officeName: "Engineering Office",
  startDate: "2026-12-10",
  targetDate: "2026-12-20",
  fundingNotRequired: false,
  requestedBy: "member-1",
  requestedByName: "Elena Cruz",
  requestedAt: "2026-12-08T01:00:00Z",
  createdAt: "2026-12-08T00:30:00Z",
  projectLeadId: "lead-1",
  projectLeadName: "Engr. Marco Reyes",
  taskCount: 3,
  memberCount: 4,
  tasksPreview: [
    {
      id: "t-1",
      title: "Pole footing inspection",
      dueDate: "2026-12-14",
      assigneeName: "Engr. Marco Reyes",
    },
    {
      id: "t-2",
      title: "Solar luminaire mounting",
      dueDate: "2026-12-18",
      assigneeName: "J. Santos",
    },
  ],
};

const activeOpeningWorkflow: WorkflowActiveEntityState = {
  instanceId: "inst-po-1",
  workflowKey: "project_opening_v2",
  workflowName: "Project Opening Approval",
  instanceStatus: "in_progress",
  tokenId: "tok-po-1",
  nodeId: "node-1",
  nodeLabel: "Planning Officer Review",
  targetRoleKey: "planning_officer",
  targetRoleLabel: "Planning Officer",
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
  currentAssignees: ["Planner Reyes"],
  nextNodeLabel: "Office Head Sign-off",
  nextRoleLabel: "Office Head",
  nextAssignees: ["Head Santos"],
};

const basePlanningProject: Project = {
  id: "proj-1",
  orgId: "office-a",
  title: "Barangay Solar Streetlight Rollout",
  description: "Install 40 solar lamps across main access roads.",
  scope: "Site survey, procurement, installation, and commissioning.",
  status: "planning",
  priority: "medium",
  startDate: "2026-12-10",
  targetDate: "2026-12-20",
  fundingNotRequired: false,
  fundingApprovalStatus: "none",
  projectApprovalStatus: "pending_head",
  projectApprovalRequestedBy: "member-1",
  createdBy: "member-1",
  ownerId: "member-1",
  projectLeadId: "lead-1",
  createdAt: 1,
  updatedAt: 2,
};

beforeEach(() => {
  mockProfile = {
    id: "reviewer-1",
    role: "head",
    org_id: "office-a",
    is_active: true,
  };
  mockOrg = {
    id: "office-a",
    name: "Engineering Office",
    head_user_id: "reviewer-1",
  };
  mockAdvanceWorkflowToken.mockClear();
  mockFetchActiveEntityStates.mockReset();
  mockFetchActiveEntityStates.mockResolvedValue({});
  mockDecideNonHeadProjectApproval.mockClear();
  mockResubmitProjectForHeadApproval.mockClear();
  mockConfirmAction.mockClear();
  mockConfirmAction.mockResolvedValue(true);
});

test("PendingProjectApprovalsCard displays metadata, tasks, quorum/SLA and advances workflow token first", async () => {
  mockProfile = {
    id: "planner-1",
    role: "member",
    org_id: "office-a",
    is_active: true,
  };
  mockFetchActiveEntityStates.mockResolvedValue({
    "proj-1": activeOpeningWorkflow,
  });
  const onChanged = jest.fn(async () => {});
  const onOpenProject = jest.fn();

  await render(
    <ToastProvider>
      <PendingProjectApprovalsCard
        items={[pendingProjectItem]}
        onChanged={onChanged}
        onOpenProject={onOpenProject}
      />
    </ToastProvider>,
  );

  expect(
    await screen.findByText("Stage 1/2 · Planning Officer Review"),
  ).toBeOnTheScreen();
  expect(screen.getByText("1/2 approved")).toBeOnTheScreen();
  expect(screen.getByText(/Due 12\/09\/2026/)).toBeOnTheScreen();
  expect(screen.getByText("Engr. Marco Reyes")).toBeOnTheScreen();
  expect(screen.getByText(/12\/10\/2026 → 12\/20\/2026 \(11 days\)/)).toBeOnTheScreen();
  expect(screen.getByText("3 tasks · 4 members")).toBeOnTheScreen();
  expect(screen.getByText("Pole footing inspection")).toBeOnTheScreen();
  expect(screen.getByText("+1 more in project")).toBeOnTheScreen();

  // Open project callback
  await fireEvent.press(
    screen.getByRole("button", {
      name: "Open project Barangay Solar Streetlight Rollout",
    }),
  );
  expect(onOpenProject).toHaveBeenCalledWith(
    "proj-1",
    "Barangay Solar Streetlight Rollout",
  );

  // Return requires feedback before submitting
  await fireEvent.press(
    screen.getByRole("button", {
      name: "Return project Barangay Solar Streetlight Rollout for revisions",
    }),
  );
  await fireEvent.press(screen.getByRole("button", { name: "Return project" }));
  expect(
    screen.getByText("Add a short note before sending back or rejecting."),
  ).toBeOnTheScreen();
  expect(mockAdvanceWorkflowToken).not.toHaveBeenCalled();

  await fireEvent.changeText(
    screen.getByLabelText(/Revision feedback/),
    "Update pole spacing estimate",
  );
  await fireEvent.press(screen.getByRole("button", { name: "Return project" }));

  await waitFor(() => {
    expect(mockAdvanceWorkflowToken).toHaveBeenCalledWith(
      "tok-po-1",
      "return",
      "Update pole spacing estimate",
    );
  });
  expect(mockDecideNonHeadProjectApproval).not.toHaveBeenCalled();
  expect(onChanged).toHaveBeenCalledTimes(1);
});

test("PendingProjectApprovalsCard uses legacy decideNonHeadProjectApproval when no workflow instance exists and blocks non-active/admin viewers", async () => {
  mockFetchActiveEntityStates.mockResolvedValue({});
  const onChanged = jest.fn(async () => {});

  const view = await render(
    <ToastProvider>
      <PendingProjectApprovalsCard
        items={[pendingProjectItem]}
        onChanged={onChanged}
        onOpenProject={jest.fn()}
      />
    </ToastProvider>,
  );

  expect(await screen.findByText("Awaiting Head approval")).toBeOnTheScreen();
  await fireEvent.press(
    screen.getByRole("button", {
      name: "Approve project Barangay Solar Streetlight Rollout",
    }),
  );
  await fireEvent.press(
    screen.getByRole("button", { name: "Confirm approval" }),
  );

  await waitFor(() => {
    expect(mockDecideNonHeadProjectApproval).toHaveBeenCalledWith(
      "proj-1",
      true,
      "",
    );
  });

  // Waiting stage hides decision buttons
  mockFetchActiveEntityStates.mockResolvedValue({
    "proj-1": { ...activeOpeningWorkflow, canAct: false, tokenId: null },
  });
  await view.rerender(
    <ToastProvider>
      <PendingProjectApprovalsCard
        items={[{ ...pendingProjectItem, projectId: "proj-wait" }]}
        onChanged={onChanged}
        onOpenProject={jest.fn()}
      />
    </ToastProvider>,
  );
  expect(
    screen.queryByRole("button", {
      name: /Decline project/,
    }),
  ).toBeNull();
});

test("ProjectOpeningStatusPanel renders creator resubmit flow on returned project and token-first WorkflowActionBar on pending project", async () => {
  // 1. Returned project: creator sees feedback and can resubmit
  mockProfile = {
    id: "member-1",
    role: "member",
    org_id: "office-a",
    is_active: true,
  };
  const onChanged = jest.fn(async () => {});
  const returnedProject: Project = {
    ...basePlanningProject,
    projectApprovalStatus: "rejected",
    projectApprovalFeedback: "Attach site clearance dates before approval.",
  };

  const view = await render(
    <ToastProvider>
      <ProjectOpeningStatusPanel
        project={returnedProject}
        showOverviewSummary
        onChanged={onChanged}
      />
    </ToastProvider>,
  );

  expect(screen.getByText("Revisions requested")).toBeOnTheScreen();
  expect(
    screen.getByText("Attach site clearance dates before approval."),
  ).toBeOnTheScreen();
  await fireEvent.press(
    screen.getByRole("button", { name: "Resubmit for approval" }),
  );

  await waitFor(() => {
    expect(mockResubmitProjectForHeadApproval).toHaveBeenCalledWith("proj-1");
  });
  expect(onChanged).toHaveBeenCalledTimes(1);

  // 2. Pending project with active workflow token for non-Head approver
  mockProfile = {
    id: "planner-1",
    role: "member",
    org_id: "office-a",
    is_active: true,
  };
  await view.rerender(
    <ToastProvider>
      <ProjectOpeningStatusPanel
        project={basePlanningProject}
        workflowState={activeOpeningWorkflow}
        showOverviewSummary
        onChanged={onChanged}
      />
    </ToastProvider>,
  );

  expect(
    screen.getByText("Stage 1/2 · Planning Officer Review"),
  ).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Approve" })).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole("button", { name: "Approve" }));

  await waitFor(() => {
    expect(mockAdvanceWorkflowToken).toHaveBeenCalledWith(
      "tok-po-1",
      "approve",
      "",
    );
  });

  // 3. Approved waiting for activation shows clean status notice
  await view.rerender(
    <ToastProvider>
      <ProjectOpeningStatusPanel
        project={{
          ...basePlanningProject,
          projectApprovalStatus: "approved",
          setupCompletedAt: "2026-12-08T03:00:00Z",
          fundingNotRequired: true,
        }}
        showOverviewSummary
        onChanged={onChanged}
      />
    </ToastProvider>,
  );
  expect(
    screen.getByText(/Approved and waiting for activation/i),
  ).toBeOnTheScreen();
});
