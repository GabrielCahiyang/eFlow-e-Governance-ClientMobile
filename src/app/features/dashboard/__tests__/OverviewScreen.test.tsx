import { expect, jest, test } from "@jest/globals";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { nativeWindow } from "../../../../platform/webRuntime";
import { colors } from "../../../components/ui/theme";
import { NavigationHeaderContext } from "../../navigation/navigationHeaderContext";
import { OverviewScreen } from "../OverviewScreen";
import type { WorkRow } from "../../../../core/web/app/features/personal-work/types";
import type { WorkspaceSnapshot } from "../../../../core/web/app/features/workspaces/types";

let mockRole = "head";
let mockWorkRows: WorkRow[] = [];
let mockWorkStale = false;
let mockCashDecisionsImpl: () => Promise<unknown[]> = async () => [];
let mockFinanceReviewsImpl: () => Promise<unknown[]> = async () => [];
const mockSelected: WorkspaceSnapshot = {
  workspace: {
    id: "workspace",
    name: "Planning Office",
    kind: "office",
    office_id: "office",
    owner_id: null,
    state: "active",
    timezone: "Asia/Manila",
  },
  projects: [
    {
      id: "project-a",
      title: "Bridge works",
      status: "active",
      kind: "office",
      home_workspace_id: "workspace",
    },
    {
      id: "project-b",
      title: "District permits",
      status: "on_hold",
      kind: "office",
      home_workspace_id: "workspace",
    },
    {
      id: "project-c",
      title: "Community desk",
      status: "planning",
      kind: "office",
      home_workspace_id: "workspace",
    },
    {
      id: "project-d",
      title: "Zoning",
      status: "active",
      kind: "office",
      home_workspace_id: "workspace",
    },
    {
      id: "archived",
      title: "Archived work",
      status: "archived",
      kind: "office",
      home_workspace_id: "workspace",
    },
    {
      id: "personal",
      title: "Personal shortcut",
      status: "active",
      kind: "personal",
      home_workspace_id: "other",
    },
  ],
};
jest.mock("../../authentication", () => ({
  useAuth: () => ({
    profile: { id: "actor", org_id: "office", role: mockRole, is_active: true },
    organization: {
      id: "office",
      name: "Planning Office",
      head_user_id: "actor",
    },
    can: () => true,
  }),
}));
jest.mock("../../communication", () => ({
  useConversationDirectory: () => ({ data: [] }),
}));
jest.mock("../../workspaces", () => ({
  useWorkspace: () => ({ selected: mockSelected, refresh: async () => {} }),
}));
jest.mock("../../personal-work/WorkFeedProvider", () => ({
  useMobileWorkFeed: () => ({
    data: { rows: mockWorkRows, issues: [], unavailable: [] },
    stale: mockWorkStale,
    refresh: async () => {},
  }),
}));
jest.mock("../homeFinance", () => ({
  headCashDecisions: () => mockCashDecisionsImpl(),
  assignedFinanceReviews: () => mockFinanceReviewsImpl(),
}));
jest.mock("../AccountingHome", () => ({ AccountingHome: () => null }));
jest.mock("../../projects/services", () => ({
  fetchProjectCompletion: async (id: string) => {
    if (id === "project-c") throw new Error("Counts unavailable");
    return id === "project-b"
      ? { completed: 0, required: 0 }
      : { completed: 2, required: 4 };
  },
}));
jest.mock("../../projects/subscriptions", () => ({
  netProjectUpdates: () => () => {},
}));
let mockInboxUpdates: any[] = [];
let mockPendingWorkflows: any[] = [];
jest.mock("../../notifications/inboxUpdates", () => ({
  fetchInboxUpdatePage: async () => ({ items: mockInboxUpdates }),
}));
jest.mock(
  "../../../../core/web/app/features/workflows/services/workflowService",
  () => ({
    WORKFLOWS_CHANGED_EVENT: "eflow:workflows-changed",
    fetchMyPendingWorkflowApprovals: async () => mockPendingWorkflows,
    fetchMySubmittedWorkflowInstances: async () => [],
  }),
);
jest.mock("../../../shared/postgresChannel", () => ({
  createPostgresChannel: () => ({
    on() {
      return this;
    },
    subscribe() {
      return this;
    },
  }),
}));
jest.mock("../../../../platform/supabase", () => ({
  supabase: { removeChannel: jest.fn(async () => "ok") },
}));

test("Head Home displays exactly three Office projects with consistent totals and no lifecycle label", async () => {
  mockRole = "head";
  const navigate = jest.fn();
  const view = await render(<OverviewScreen navigate={navigate} />);
  expect(await view.findByText("2 of 4 tasks completed")).toBeOnTheScreen();
  expect(view.getByText("50%")).toBeOnTheScreen();
  expect(view.getByText("No tasks yet")).toBeOnTheScreen();
  expect(view.getByText("Progress unavailable")).toBeOnTheScreen();
  expect(view.queryByText("Zoning")).toBeNull();
  expect(view.queryByText("Planning")).toBeNull();
  expect(view.queryByText("Archived work")).toBeNull();
  expect(view.queryByText("Personal shortcut")).toBeNull();
  expect(view.queryByText("Favorites")).toBeNull();
  expect(view.getByText("Needs your decision")).toBeOnTheScreen();
  expect(view.getByText(/Planning Office/)).toBeOnTheScreen();
  expect(view.queryByText("Appointed Office Head")).toBeNull();
  expect(
    view.getByRole("button", { name: "See all projects" }),
  ).toBeOnTheScreen();
  expect(
    view.getByLabelText("Project completion: 50%"),
  ).toBeOnTheScreen();
    expect(view.getByText("Decisions")).toBeOnTheScreen();
    expect(view.getByLabelText("0 work items at risk")).toBeOnTheScreen();
    expect(
      view.queryByRole("button", { name: "0 work items at risk" }),
    ).toBeNull();
  await fireEvent.press(view.getByRole("button", { name: "Bridge works" }));
  expect(navigate).toHaveBeenLastCalledWith({
    name: "project",
    id: "project-a",
    workspaceId: "workspace",
  });
  await fireEvent.press(
    view.getByRole("button", { name: "See all projects" }),
  );
  expect(navigate).toHaveBeenLastCalledWith({ name: "projects" });
  await fireEvent.press(view.getByRole("button", { name: "Analytics" }));
  expect(navigate).toHaveBeenLastCalledWith({ name: "reports" });
  await fireEvent.press(view.getByRole("button", { name: "Office Budget" }));
  expect(navigate).toHaveBeenLastCalledWith({ name: "budget" });
});

test("Head Home displays attention cards with category labels for pending reviews", async () => {
  mockRole = "head";
  const navigate = jest.fn();
  const reviewRow = {
    id: "review-task",
    rootId: "review-task",
    key: "review-task",
    title: "Commercial Permit Inspection",
    kind: "office-task",
    status: "for_review",
    mine: false,
    leading: false,
    actionable: false,
    history: false,
    workspaceId: "workspace",
    timezone: "Asia/Manila",
    projectTitle: "District permits",
    projectId: "project-b",
    relation: "Head",
    task: {
      id: "review-task",
      status: "for_review",
      reviewerId: "actor",
      assigneeId: "other-user",
      latestSubmission: {
        id: "submission-1",
        submitterId: "other-user",
        submittedAt: 1234567,
      },
    },
  } as unknown as WorkRow;
  mockWorkRows = [reviewRow];
  try {
    const view = await render(<OverviewScreen navigate={navigate} />);
    expect(
      await view.findByText("Commercial Permit Inspection"),
    ).toBeOnTheScreen();
    expect(view.getByText("Review required")).toBeOnTheScreen();
    expect(view.getByText("Review work · District permits")).toBeOnTheScreen();
    expect(
      view.queryByText("Action required · Review work · District permits"),
    ).toBeNull();
    await fireEvent.press(
      view.getByRole("button", {
        name: "Review required. Commercial Permit Inspection",
      }),
    );
    expect(navigate).toHaveBeenCalledWith(
      expect.objectContaining({
        view: "review",
        recordId: "submission-1",
      }),
    );
  } finally {
    mockWorkRows = [];
  }
});

test("Head Home deduplicates the leading Action required prefix while preserving its eyebrow", async () => {
  mockRole = "head";
  const navigate = jest.fn();
  const blockedTaskRow = {
    id: "blocked-task",
    rootId: "blocked-task",
    key: "blocked-task",
    title: "Clearance bottleneck",
    kind: "office-task",
    status: "in_progress",
    mine: true,
    leading: true,
    actionable: true,
    history: false,
    blocker: "Waiting on clearance",
    workspaceId: "workspace",
    timezone: "Asia/Manila",
    projectTitle: "Bridge works",
    projectId: "project-a",
    relation: "Task Lead",
    task: {
      id: "blocked-task",
      orgId: "office",
      assigneeId: "actor",
      status: "in_progress",
    },
  } as unknown as WorkRow;
  mockWorkRows = [blockedTaskRow];
  try {
    const view = await render(<OverviewScreen navigate={navigate} />);
    expect(
      await view.findAllByText("Clearance bottleneck"),
    ).toHaveLength(1);
    expect(view.queryByText("Office Risks")).toBeNull();
    expect(view.getByText("Action required")).toBeOnTheScreen();
    expect(
      StyleSheet.flatten(view.getByText("Action required").props.style).color,
    ).toBe(colors.danger);
    expect(
      view.getByText("Blocker reported · Bridge works · Task Lead"),
    ).toBeOnTheScreen();
    expect(
      view.queryByText(
        "Action required · Blocker reported · Bridge works · Task Lead",
      ),
    ).toBeNull();
    expect(view.getByLabelText("1 work item at risk")).toBeOnTheScreen();
    expect(
      view.queryByRole("button", { name: "1 work item at risk" }),
    ).toBeNull();
  } finally {
    mockWorkRows = [];
  }
});

test("Member Home displays personalized command center with contributor visibility and action hierarchy", async () => {
  mockRole = "member";
  const navigate = jest.fn();
  const row = {
    id: "task",
    rootId: "task",
    key: "task",
    title: "Road survey",
    kind: "office-task",
    status: "changes_requested",
    mine: true,
    leading: true,
    actionable: true,
    history: false,
    workspaceId: "workspace",
    timezone: "Asia/Manila",
    projectTitle: "Bridge works",
    relation: "Task Lead",
    task: { id: "task", assigneeId: "actor" },
  } as WorkRow;
  mockWorkRows = [
    row,
    { ...row, key: "waiting", title: "Check permits", status: "for_review" },
    {
      ...row,
      id: "inventory-node",
      key: "contributor",
      kind: "office-node",
      title: "Verify inventory",
      status: "in_progress",
      blocker: "Waiting for the inventory list",
      leading: false,
      relation: "Contributor",
    },
  ];
  mockInboxUpdates = [
    {
      id: "notif-1",
      type: "task_assigned",
      title: "New subtask assigned",
      message: "You were assigned to verify soil samples",
      read: false,
      createdAt: Date.now() - 3600_000,
    },
  ];
  try {
    const view = await render(<OverviewScreen navigate={navigate} />);
    // Hero summary carries the personal work counts; no duplicate overview card.
    expect(view.queryByText("Personal Work Overview")).toBeNull();
    expect(view.getByText("Planning Office")).toBeOnTheScreen();
    expect(view.getByText("Overdue")).toBeOnTheScreen();
    expect(view.getByText("Due today")).toBeOnTheScreen();
    expect(view.getByText("Awaiting review")).toBeOnTheScreen();

    // Section B: Needs your action - both lead and contributor visible
    expect(view.getByText("Needs your action")).toBeOnTheScreen();
    expect(view.getByText("Road survey")).toBeOnTheScreen();
    expect(
      view.getByRole("button", {
        name: "Road survey, Changes requested, Task Lead, Bridge works",
      }),
    ).toBeOnTheScreen();

    const inventoryRow = view.getByRole("button", {
      name: "Verify inventory, Stuck, Contributor, Bridge works, Blocker: Waiting for the inventory list",
    });
    expect(within(inventoryRow).getByText("Verify inventory")).toBeOnTheScreen();
    expect(
      within(inventoryRow).getByText("Blocker: Waiting for the inventory list"),
    ).toBeOnTheScreen();
    expect(view.queryByText("Status")).toBeNull();
    expect(view.queryByText("Role")).toBeNull();
    expect(view.queryByText("Review requested changes")).toBeNull();
    expect(view.queryByText("Open assigned subtask")).toBeNull();

    // Section D: Latest updates
    expect(view.getByText("Latest updates")).toBeOnTheScreen();
    expect(view.getByText("New subtask assigned")).toBeOnTheScreen();

    // Section E: Waiting on others
    expect(view.getByText("Waiting on others")).toBeOnTheScreen();
    expect(view.getByText("Check permits")).toBeOnTheScreen();
    expect(view.getByText("Awaiting independent review")).toBeOnTheScreen();

    // Hero stat tiles are non-clickable across all roles
    expect(view.queryByRole("button", { name: /overdue work item/ })).toBeNull();
    expect(view.queryByRole("button", { name: /due today/ })).toBeNull();
    expect(view.queryByRole("button", { name: /awaiting review/ })).toBeNull();
    await fireEvent.press(view.getByText("Overdue"));
    await fireEvent.press(view.getByText("Due today"));
    await fireEvent.press(view.getByText("Awaiting review"));
    expect(navigate).not.toHaveBeenCalled();

    await fireEvent.press(inventoryRow);
    expect(navigate).toHaveBeenCalledWith({
      name: "task",
      id: "task",
      nodeId: "inventory-node",
      view: "subitems",
      workspaceId: "workspace",
    });

    // Compact "See all ›" section header actions
    expect(
      view.getByRole("button", { name: "See all assigned work" }),
    ).toBeOnTheScreen();
    expect(
      view.getByRole("button", { name: "See all in Inbox" }),
    ).toBeOnTheScreen();
    expect(view.queryByText("Project Progress")).toBeNull();
  } finally {
    mockWorkRows = [];
    mockInboxUpdates = [];
  }
});

test("Member Home hides Waiting on Others when no items are pending review or blocked", async () => {
  mockRole = "member";
  mockWorkRows = [
    {
      id: "task-open",
      rootId: "task-open",
      key: "task-open",
      title: "Active task",
      kind: "office-task",
      status: "in_progress",
      mine: true,
      leading: true,
      actionable: true,
      history: false,
      workspaceId: "workspace",
      timezone: "Asia/Manila",
      projectTitle: "Bridge works",
      relation: "Task Lead",
      task: { id: "task-open", assigneeId: "actor" },
    } as WorkRow,
  ];
  try {
    const view = await render(<OverviewScreen navigate={jest.fn()} />);
    expect(view.getByText("Needs your action")).toBeOnTheScreen();
    expect(view.getByText("Active task")).toBeOnTheScreen();
    expect(view.queryByText("Waiting on others")).toBeNull();
  } finally {
    mockWorkRows = [];
  }
});

test("Head Home keeps loaded work and cash decisions visible during stale background refresh", async () => {
  mockRole = "head";
  mockCashDecisionsImpl = async () => [
    {
      key: "cash:1",
      title: "Survey allowance",
      description: "Waiting Head authorization",
      priority: 1,
      sort: 1,
      route: { name: "accounting_releases", recordId: "req-1" },
    },
  ];
  mockWorkRows = [
    {
      id: "task-stale",
      rootId: "task-stale",
      key: "task-stale",
      title: "Drainage review",
      kind: "office-task",
      status: "for_review",
      mine: true,
      leading: true,
      actionable: true,
      history: false,
      workspaceId: "workspace",
      timezone: "Asia/Manila",
      projectTitle: "Bridge works",
      projectId: "project-a",
      relation: "Task Lead",
      task: {
        id: "task-stale",
        orgId: "office",
        assigneeId: "worker",
        reviewerId: "actor",
        status: "for_review",
        latestSubmission: { id: "s1", submitterId: "worker" },
      },
    } as unknown as WorkRow,
  ];
  try {
    const view = await render(<OverviewScreen navigate={jest.fn()} />);
    expect(await view.findByText("Survey allowance")).toBeOnTheScreen();
    expect(view.getAllByText("Drainage review").length).toBeGreaterThan(0);

    let resolveCash!: (value: unknown[]) => void;
    mockCashDecisionsImpl = () =>
      new Promise<unknown[]>((resolve) => {
        resolveCash = resolve;
      });
    mockWorkStale = true;
    await view.rerender(<OverviewScreen navigate={jest.fn()} />);
    await act(async () => {
      nativeWindow.dispatchEvent({ type: "eflow:finance-updated" });
    });

    expect(view.getByText("Survey allowance")).toBeOnTheScreen();
    expect(view.getAllByText("Drainage review").length).toBeGreaterThan(0);

    await act(async () => {
      resolveCash([
        {
          key: "cash:1",
          title: "Survey allowance",
          description: "Waiting Head authorization",
          priority: 1,
          sort: 1,
          route: { name: "accounting_releases", recordId: "req-1" },
        },
      ]);
    });
  } finally {
    mockWorkRows = [];
    mockWorkStale = false;
    mockCashDecisionsImpl = async () => [];
    mockFinanceReviewsImpl = async () => [];
  }
});

test("Head Home Current Projects risk pill uses simple text break strategy so Overdue work does not clip", async () => {
  mockRole = "head";
  mockWorkRows = [
    {
      id: "overdue-task",
      rootId: "overdue-task",
      key: "overdue-task",
      title: "Road grading",
      kind: "office-task",
      status: "in_progress",
      due: "2020-01-01",
      mine: true,
      leading: true,
      actionable: true,
      history: false,
      workspaceId: "workspace",
      timezone: "Asia/Manila",
      projectTitle: "Bridge works",
      projectId: "project-a",
      relation: "Task Lead",
      task: {
        id: "overdue-task",
        orgId: "office",
        assigneeId: "actor",
        status: "in_progress",
      },
    } as unknown as WorkRow,
  ];
  try {
    const view = await render(<OverviewScreen navigate={jest.fn()} />);
    const riskText = await view.findByText("Overdue work");
    expect(riskText).toBeOnTheScreen();
    expect(riskText.props.textBreakStrategy).toBe("simple");
    expect(StyleSheet.flatten(riskText.props.style)).toMatchObject({
      fontSize: 11,
      lineHeight: 15,
      flexShrink: 1,
    });
  } finally {
    mockWorkRows = [];
  }
});

test.each(["head", "member"] as const)(
  "%s Home extends HomeBody flush to the bottom without an awkward shadow or bottom container gap",
  async (role) => {
    mockRole = role;
    const view = await render(
      <NavigationHeaderContext.Provider
        value={{
          onBack: jest.fn(),
          backHint: "Returns to Home",
          topInset: 24,
          bottomInset: 108,
        }}
      >
        <OverviewScreen navigate={jest.fn()} />
      </NavigationHeaderContext.Provider>,
    );
    const homeBody = view.getByTestId("home-body");
    const bodyStyle = StyleSheet.flatten(homeBody.props.style);
    expect(bodyStyle).toMatchObject({
      flexGrow: 1,
      paddingBottom: 124,
    });
    expect(bodyStyle.marginBottom).toBeUndefined();
    expect(bodyStyle.elevation).toBeUndefined();
    expect(bodyStyle.shadowOpacity).toBeUndefined();
    expect(bodyStyle.shadowRadius).toBeUndefined();

    let scroll = homeBody.parent;
    while (scroll && !scroll.props?.contentContainerStyle) {
      scroll = scroll.parent;
    }
    expect(scroll).toBeTruthy();
    expect(
      StyleSheet.flatten(scroll?.props.contentContainerStyle).paddingBottom,
    ).toBe(0);
  },
);

test("Head and Member Home display pending workflow approvals and navigate to target record", async () => {
  mockPendingWorkflows = [
    {
      tokenId: "tok-proj-1",
      instanceId: "inst-proj-1",
      blueprintId: "bp-1",
      workflowKey: "project_opening_approval",
      workflowName: "Project Opening Approval",
      versionId: "v1",
      versionNumber: 1,
      entityType: "project_opening",
      entityId: "proj-open-1",
      entityTitle: "Drainage Rehab Phase 2",
      originOfficeId: "office",
      officeName: "Planning Office",
      requesterId: "other-user",
      requesterName: "Ana Santos",
      nodeId: "n1",
      nodeLabel: "Office Head Sign-off",
      targetRoleKey: "head",
      targetRoleLabel: "Office Head",
      approvalPolicy: "any_one",
      approvalsRecorded: 0,
      approvalsRequired: 1,
      contextSnapshot: {},
      enteredAt: "2026-11-18T01:00:00Z",
      dueAt: null,
      canReturn: true,
      canReject: true,
    },
  ];
  try {
    mockRole = "head";
    const headNav = jest.fn();
    const headView = await render(<OverviewScreen navigate={headNav} />);
    expect(await headView.findByText("Drainage Rehab Phase 2")).toBeOnTheScreen();
    await fireEvent.press(headView.getByText("Drainage Rehab Phase 2"));
    expect(headNav).toHaveBeenCalledWith({ name: "project", id: "proj-open-1" });
    await headView.unmount();

    mockRole = "member";
    const memberNav = jest.fn();
    const memberView = await render(<OverviewScreen navigate={memberNav} />);
    expect(await memberView.findByText("Pending approvals")).toBeOnTheScreen();
    expect(memberView.getByText("Drainage Rehab Phase 2")).toBeOnTheScreen();
  } finally {
    mockPendingWorkflows = [];
  }
});
