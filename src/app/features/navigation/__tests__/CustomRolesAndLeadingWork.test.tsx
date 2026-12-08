import { expect, jest, test } from "@jest/globals";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { resolvePermissions } from "../../../../core/web/app/features/permissions/selectors";
import {
  hasAccountingExecutionAccess,
  hasAccountingOverviewAccess,
  hasReportsAccess,
} from "../../../shared/roleAccess";
import { canOpenNativeSection } from "../nativeNavigation";
import { moreDestinations } from "../moreDestinations";
import { resolveMobileRoute, routeFitsWorkspace } from "../mobileScope";
import { pendingWorkflowRoute } from "../../workflows/pendingApprovalRouting";
import type { WorkspaceSnapshot } from "../../../../core/web/app/features/workspaces/types";
import type { PendingWorkflowApproval } from "../../../../core/web/app/features/workflows/types";
import {
  WorkFeedProvider,
  useHasLeadingWork,
} from "../../personal-work/WorkFeedProvider";
import { ProjectPeople } from "../../projects/ProjectPeople";
import type { Project } from "../../../../core/web/app/features/projects/services/types";

let mockFeedRows: Array<Record<string, unknown>> = [];

jest.mock("../../../../core/web/app/features/personal-work/services/workFeedService", () => ({
  loadWorkFeed: async () => ({
    rows: mockFeedRows,
    counts: { all: mockFeedRows.length, open: mockFeedRows.length, overdue: 0 },
  }),
}));

jest.mock("../../../../core/web/app/features/project-members/services/memberService", () => ({
  fetchMembers: async () => ({
    kind: "office",
    offices: [],
    members: [
      {
        user_id: "u-andres",
        project_office_id: "po-1",
        office: "office-1",
        office_name: "LEDIPO",
        name: "Andres Manili",
        engagement: "Permanent",
        access_end: null,
        until_close: true,
        access_ended_at: null,
        eligible: true,
        access: "active",
        state: "active",
      },
      {
        user_id: "u-gabriel",
        project_office_id: "po-1",
        office: "office-1",
        office_name: "LEDIPO",
        name: "Gabriel Cahiyang",
        engagement: "OJT",
        access_end: null,
        until_close: true,
        access_ended_at: null,
        eligible: true,
        access: "active",
        state: "active",
      },
      {
        user_id: "u-james",
        project_office_id: "po-1",
        office: "office-1",
        office_name: "LEDIPO",
        name: "James Denoy",
        engagement: "Permanent",
        access_end: null,
        until_close: true,
        access_ended_at: null,
        eligible: true,
        access: "active",
        state: "active",
      },
      {
        user_id: "u-kurt",
        project_office_id: "po-1",
        office: "office-1",
        office_name: "LEDIPO",
        name: "Kurt Dichosa",
        engagement: "Permanent",
        access_end: null,
        until_close: true,
        access_ended_at: null,
        eligible: true,
        access: "active",
        state: "active",
      },
    ],
  }),
}));

jest.mock("../../../../core/web/app/features/project-offices/services/projectOfficeService", () => ({
  fetchProjectOffices: async () => ({
    offices: [
      {
        id: "po-1",
        invitation_status: "joined",
        relationship_type: "lead",
      },
    ],
    members: [
      {
        project_office_id: "po-1",
        user_id: "u-andres",
        can_edit: true,
      },
    ],
  }),
}));

jest.mock("../../authentication", () => ({
  useAuth: () => ({
    profile: {
      id: "u-james",
      role: "head",
      org_id: "office-1",
      is_active: true,
    },
    organization: { id: "office-1", name: "LEDIPO" },
    can: () => true,
  }),
}));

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
  supabase: {
    removeChannel: jest.fn(),
    from: (table: string) => ({
      select: () => {
        if (table === "custom_roles") {
          return Promise.resolve({
            data: [
              {
                key: "bagong_role",
                label: "Bagong Role",
                description: "Custom office subrole",
                base_role: "member",
              },
            ],
            error: null,
          });
        }
        return {
          in: async () => ({
            data: [
              { id: "u-andres", role: "member", custom_role_key: "bagong_role" },
              { id: "u-gabriel", role: "member", custom_role_key: null },
              { id: "u-james", role: "head", custom_role_key: null },
              { id: "u-kurt", role: "accounting_staff", custom_role_key: null },
            ],
            error: null,
          }),
        };
      },
    }),
  },
}));

test("resolvePermissions enforces Web permission dependencies and blocks Admin-only escalation on custom roles", () => {
  const customRole = { key: "ledipo_treasury", baseRole: "member" as const };

  // Missing prerequisite navigation.accounting_releases strips accounting.release_cash
  const missingPrereq = resolvePermissions(
    "member",
    [
      { role: "ledipo_treasury", permission: "accounting.release_cash", allowed: true },
      { role: "ledipo_treasury", permission: "users.manage", allowed: true },
      { role: "ledipo_treasury", permission: "navigation.user_management", allowed: true },
    ],
    [],
    customRole,
  );
  expect(missingPrereq.has("accounting.release_cash")).toBe(false);
  expect(missingPrereq.has("users.manage")).toBe(false);

  // With prerequisite granted, Rule 5 allows custom role treasury execution
  const withPrereq = resolvePermissions(
    "member",
    [
      { role: "ledipo_treasury", permission: "navigation.accounting_releases", allowed: true },
      { role: "ledipo_treasury", permission: "accounting.release_cash", allowed: true },
      { role: "ledipo_treasury", permission: "accounting.settle_liquidation", allowed: true },
      { role: "ledipo_treasury", permission: "navigation.reports", allowed: true },
    ],
    [],
    customRole,
  );
  expect(withPrereq.has("navigation.accounting_releases")).toBe(true);
  expect(withPrereq.has("accounting.release_cash")).toBe(true);
  expect(withPrereq.has("accounting.settle_liquidation")).toBe(true);

  const can = (perm: string) => withPrereq.has(perm);
  const customProfile = {
    role: "member" as const,
    custom_role_key: "ledipo_treasury",
    is_active: true,
  };
  expect(hasAccountingExecutionAccess(customProfile, can, "accounting.release_cash")).toBe(true);
  expect(hasAccountingOverviewAccess(customProfile, can)).toBe(true);
  expect(hasReportsAccess(customProfile, can)).toBe(true);
  expect(
    hasAccountingExecutionAccess(
      { role: "admin", custom_role_key: null, is_active: true },
      () => true,
      "accounting.release_cash",
    ),
  ).toBe(false);
});

test("contextual hasLeadingWork unlocks Reviews for appointed Task Leads, and custom roles unlock permitted destinations without duplicate budget rows", () => {
  const memberOnlyTasks = (perm: string) => perm === "navigation.tasks";

  expect(canOpenNativeSection("member", "reviews", memberOnlyTasks, false)).toBe(false);
  expect(canOpenNativeSection("member", "reviews", memberOnlyTasks, true)).toBe(true);

  const withoutLead = moreDestinations("member", memberOnlyTasks, true, {
    hasLeadingWork: false,
  });
  expect(withoutLead.find((d) => d.id === "reviews")).toBeUndefined();

  const withLead = moreDestinations("member", memberOnlyTasks, true, {
    hasLeadingWork: true,
  });
  expect(withLead.find((d) => d.id === "reviews")).toBeDefined();

  // Custom role granted accounting_releases + department_budgets + reports
  const customCan = (perm: string) =>
    [
      "navigation.tasks",
      "navigation.projects",
      "navigation.accounting_releases",
      "navigation.department_budgets",
      "navigation.reports",
    ].includes(perm);
  const customMore = moreDestinations("member", customCan, true, {
    isCustomRole: true,
  });
  expect(customMore.map((d) => d.id)).toContain("accounting_releases");
  expect(customMore.map((d) => d.id)).not.toContain("budget");
  expect(customMore.map((d) => d.id)).toContain("reports");

  expect(
    resolveMobileRoute(
      { name: "accounting_releases" },
      "member",
      customCan,
      undefined,
      { isCustomRole: true },
    ).disposition,
  ).toBe("native");
  expect(
    resolveMobileRoute(
      { name: "reports" },
      "member",
      customCan,
      undefined,
      { isCustomRole: true },
    ).disposition,
  ).toBe("native");
});

test("useHasLeadingWork reflects live leading rows from WorkFeedProvider", async () => {
  mockFeedRows = [
    {
      key: "task:1",
      id: "1",
      rootId: "1",
      title: "Contributor task",
      kind: "office-task",
      status: "in_progress",
      mine: true,
      leading: false,
      history: false,
      actionable: true,
    },
  ];
  const wrapper = ({ children }: { children: ReactNode }) => (
    <WorkFeedProvider>{children}</WorkFeedProvider>
  );
  const first = await renderHook(() => useHasLeadingWork(), { wrapper });
  expect(first.result.current).toBe(false);
  await first.unmount();

  mockFeedRows = [
    {
      key: "task:2",
      id: "2",
      rootId: "2",
      title: "Lead task",
      kind: "office-task",
      status: "in_progress",
      mine: true,
      leading: true,
      history: false,
      actionable: true,
    },
  ];
  const second = await renderHook(() => useHasLeadingWork(), { wrapper });
  await waitFor(() => expect(second.result.current).toBe(true));
});

test("ProjectPeople displays assigned custom_role_key labels alongside permanent roles and filters by custom role", async () => {
  await render(
    <ProjectPeople
      project={{ id: "proj-1", title: "LGU Digital Portal" } as Project}
      onClose={jest.fn()}
      onManage={jest.fn()}
    />,
  );

  expect(await screen.findByText("Andres Manili")).toBeOnTheScreen();
  expect(screen.getByText("Bagong Role")).toBeOnTheScreen();
  expect(screen.getAllByText("Member").length).toBeGreaterThanOrEqual(2);
  expect(screen.getByText("Head")).toBeOnTheScreen();
  expect(screen.getByText("Accounting Staff")).toBeOnTheScreen();

  await fireEvent.changeText(
    screen.getByPlaceholderText("Search people or roles"),
    "Bagong",
  );
  expect(screen.getByText("Andres Manili")).toBeOnTheScreen();
  expect(screen.queryByText("Gabriel Cahiyang")).toBeNull();
  expect(screen.queryByText("Kurt Dichosa")).toBeNull();
});

test("routeFitsWorkspace allows planning projects for ProjectScreen, Head deep-links to single cash requests, and member petty_cash_request without taskId falls back to inline review", () => {
  const snapshot = {
    workspace: { kind: "office" },
    projects: [
      { id: "proj-plan", status: "planning", title: "Draft Bridge Proposal" },
      { id: "proj-active", status: "active", title: "Active Road Works" },
    ],
  } as unknown as WorkspaceSnapshot;

  expect(
    routeFitsWorkspace({ name: "project", id: "proj-plan" }, snapshot),
  ).toBe(true);
  expect(
    routeFitsWorkspace(
      { name: "task", projectId: "proj-plan", taskId: "t-1" },
      snapshot,
    ),
  ).toBe(false);
  expect(
    routeFitsWorkspace(
      { name: "task", projectId: "proj-active", taskId: "t-2" },
      snapshot,
    ),
  ).toBe(true);

  const headCan = (perm: string) => perm === "navigation.department_budgets";
  expect(
    resolveMobileRoute(
      { name: "budget", view: "requests", recordId: "req-1" },
      "head",
      headCan,
    ).disposition,
  ).toBe("native");
  expect(
    resolveMobileRoute(
      { name: "budget", view: "requests" },
      "head",
      headCan,
    ).disposition,
  ).toBe("denied");

  const tokenWithoutTask: PendingWorkflowApproval = {
    tokenId: "tok-cash-1",
    instanceId: "inst-cash-1",
    blueprintId: "bp-1",
    workflowKey: "petty_cash_request",
    workflowName: "Task Cash Request",
    versionId: "v1",
    versionNumber: 1,
    entityType: "petty_cash_request",
    entityId: "req-9",
    entityTitle: "Field Materials Cash Request",
    originOfficeId: "office-1",
    officeName: "Engineering Office",
    requesterId: "member-2",
    requesterName: "Ana Cruz",
    nodeId: "n-1",
    nodeLabel: "Budget Officer Review",
    targetRoleKey: "budget_reviewer",
    targetRoleLabel: "Budget Reviewer",
    approvalPolicy: "any_one",
    approvalsRecorded: 0,
    approvalsRequired: 1,
    contextSnapshot: {},
    enteredAt: "2026-12-08T01:00:00Z",
    dueAt: null,
    canReturn: true,
    canReject: true,
  };

  expect(pendingWorkflowRoute(tokenWithoutTask, "member")).toBeUndefined();
  expect(pendingWorkflowRoute(tokenWithoutTask, "head")).toEqual({
    name: "budget",
    view: "requests",
    recordId: "req-9",
    recordType: "petty_cash_request",
    financialOfficeId: "office-1",
  });
});
