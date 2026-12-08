import { expect, jest, test } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { OfficeBudgetScreen } from "../OfficeBudgetScreen";

jest.mock("@react-navigation/native", () => ({ useIsFocused: () => true }));
jest.mock("../../authentication", () => ({
  useAuth: () => ({
    profile: { id: "accountant", role: "accounting_staff", org_id: "office-a" },
    organization: { name: "QA Office" },
    can: () => true,
  }),
}));
jest.mock("../financialScope", () => ({ financialOffices: async () => [] }));
jest.mock("../useBudget", () => ({
  useBudget: () => ({ refresh: jest.fn() }),
}));
jest.mock("../useOfficeFinanceUpdates", () => ({
  useOfficeFinanceUpdates: jest.fn(),
}));
jest.mock("../CashRequestCard", () => ({ CashRequestCard: () => null }));
let mockRpcImpl = async (
  _fn: string,
  _args?: Record<string, unknown>,
): Promise<{ data: unknown; error: { message: string } | null }> => ({
  data: null,
  error: { message: "Summary unavailable" },
});
jest.mock("../../../../platform/supabase", () => ({
  supabase: {
    rpc: (fn: string, args?: Record<string, unknown>) => mockRpcImpl(fn, args),
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () =>
            Promise.resolve({
              data: [{ id: "fiscal-a", fiscal_year: new Date().getFullYear() }],
              error: null,
            }),
        }),
      }),
    }),
  },
}));
const defaultReportRequests = [
  {
    id: "request-a",
    request_number: 1,
    purpose: "Approved QA release",
    status: "scheduled_for_release",
    requested_amount: 250,
  },
  {
    id: "request-b",
    request_number: 2,
    purpose: "Awaiting Head",
    status: "pending_department_approval",
    requested_amount: 100,
  },
];
let mockReportRequests = defaultReportRequests;
jest.mock(
  "../../../../core/web/app/features/budget/services/budgetReportReads",
  () => ({
    budgetReportRead: async () => ({
      data: mockReportRequests,
    }),
  }),
);

test("Accounting shows only the cash work entry points even when the Office summary fails", async () => {
  const navigate = jest.fn();
  await render(<OfficeBudgetScreen navigate={navigate} />);
  expect(
    await screen.findByText(
      "We couldn't load this information. Please try again.",
    ),
  ).toBeOnTheScreen();
  expect(
    screen.getByText(`QA Office · FY ${new Date().getFullYear()}`),
  ).toBeOnTheScreen();
  expect(
    screen.getByRole("header", { name: "Accounting" }),
  ).toBeOnTheScreen();
  for (const label of [
    "Annual budget",
    "General Journal",
    "Financial Audit Trail",
    "Account mapping",
    "Office petty cash",
    "Export CSV",
  ])
    expect(screen.queryByText(label)).toBeNull();

  await fireEvent.press(
    screen.getByRole("button", { name: "Requests & releases" }),
  );
  expect(navigate).toHaveBeenCalledWith(
    expect.objectContaining({
      name: "accounting_releases",
      financialOfficeId: "office-a",
    }),
  );
  await fireEvent.press(
    screen.getByRole("button", { name: "Assigned reviews" }),
  );
  expect(navigate).toHaveBeenCalledWith({ name: "financial_reviews" });
});

test("the queue is independent of the summary and opens the exact authorized request context", async () => {
  const navigate = jest.fn();
  await render(
    <OfficeBudgetScreen initialView="requests" navigate={navigate} />,
  );
  const row = await screen.findByRole("button", {
    name: "FR-00001 · Approved QA release",
  });
  expect(screen.queryByText(/Awaiting Head/)).toBeNull();
  await fireEvent.changeText(
    screen.getByPlaceholderText("Search cash requests"),
    "FR-00001",
  );
  await fireEvent.press(row);
  expect(navigate).toHaveBeenCalledWith(
    expect.objectContaining({
      name: "accounting_releases",
      recordId: "request-a",
      financialOfficeId: "office-a",
      fiscalYear: new Date().getFullYear(),
    }),
  );
});

test("queue renders the compact pipeline summary and filters requests by workflow stage", async () => {
  await render(<OfficeBudgetScreen initialView="requests" navigate={jest.fn()} />);
  expect(await screen.findByText("READY TO RELEASE")).toBeOnTheScreen();
  expect(screen.getByText("IN REVIEW")).toBeOnTheScreen();
  expect(
    screen.getByRole("button", { name: "FR-00001 · Approved QA release" }),
  ).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole("button", { name: "Settled · 0" }));
  expect(
    screen.queryByRole("button", { name: "FR-00001 · Approved QA release" }),
  ).toBeNull();
  expect(screen.getByText("No matching cash requests")).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole("button", { name: "Clear filters" }));
  expect(
    screen.getByRole("button", { name: "FR-00001 · Approved QA release" }),
  ).toBeOnTheScreen();
});

test("empty cash request queue renders without a refresh button", async () => {
  mockReportRequests = [];
  try {
    await render(<OfficeBudgetScreen initialView="requests" navigate={jest.fn()} />);
    expect(await screen.findByText("No cash requests here yet")).toBeOnTheScreen();
    expect(
      screen.queryByRole("button", { name: "Refresh cash requests" }),
    ).toBeNull();
  } finally {
    mockReportRequests = defaultReportRequests;
  }
});

test("shows pending cash requests to Accounting when assigned an active workflow approval stage with quorum and SLA badges", async () => {
  const prevRpc = mockRpcImpl;
  mockRpcImpl = async (fn: string) => {
    if (fn === "wf_active_entity_states") {
      return {
        data: {
          "request-b": {
            instanceId: "inst-b",
            workflowKey: "task_cash_v2",
            workflowName: "Task Cash Request",
            instanceStatus: "in_progress",
            tokenId: "tok-b",
            nodeId: "node-1",
            nodeLabel: "Accounting Pre-Check",
            targetRoleKey: "accounting_staff",
            targetRoleLabel: "Accounting Staff",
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
          },
        },
        error: null,
      };
    }
    return { data: null, error: { message: "Summary unavailable" } };
  };
  try {
    await render(
      <OfficeBudgetScreen initialView="requests" navigate={jest.fn()} />,
    );
    expect(
      await screen.findByRole("button", { name: "FR-00002 · Awaiting Head" }),
    ).toBeOnTheScreen();
    expect(
      screen.getByText("Stage 1/2 · Accounting Pre-Check"),
    ).toBeOnTheScreen();
    expect(screen.getByText("Action needed")).toBeOnTheScreen();
    expect(screen.getByText("1/2 approved")).toBeOnTheScreen();
    expect(screen.getByText(/Due 12\/09\/2026/)).toBeOnTheScreen();
  } finally {
    mockRpcImpl = prevRpc;
  }
});

test("Accounting overview mounts ProjectFundingCertificationsCard for pending project funding certifications", async () => {
  const prevRpc = mockRpcImpl;
  mockRpcImpl = async (fn: string) => {
    if (fn === "list_pending_project_funding_certifications") {
      return {
        data: [
          {
            id: "fr-acct-1",
            projectId: "proj-water-1",
            projectTitle: "Public Market Drainage Upgrade",
            projectScope: "Culvert repair",
            projectStatus: "planning",
            publicationState: "draft",
            orgId: "office-a",
            requestedBy: "head-a",
            requestedByName: "Head Santos",
            headApprovedBy: "head-a",
            headApprovedByName: "Head Santos",
            headApprovedAt: "2026-12-08T01:00:00Z",
            reason: "Priority flood control",
            status: "pending_accounting",
            createdAt: "2026-12-08T00:45:00Z",
            totalAmount: 85000,
            lines: [
              {
                partitionId: "part-1",
                sourceName: "Capital Outlay",
                fiscalYear: 2026,
                amount: 85000,
                available: 120000,
              },
            ],
            canEndorse: false,
            canCertify: true,
          },
        ],
        error: null,
      };
    }
    if (fn === "wf_active_entity_states") {
      return { data: {}, error: null };
    }
    return { data: null, error: { message: "Summary unavailable" } };
  };
  try {
    await render(<OfficeBudgetScreen navigate={jest.fn()} />);
    expect(
      await screen.findByText("Project funding approvals"),
    ).toBeOnTheScreen();
    expect(
      screen.getByText("Public Market Drainage Upgrade"),
    ).toBeOnTheScreen();
    expect(screen.getAllByText("₱85,000.00").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("FY 2026 · Capital Outlay")).toBeOnTheScreen();
    expect(
      screen.getByRole("button", {
        name: "Certify & reserve funds for Public Market Drainage Upgrade",
      }),
    ).toBeOnTheScreen();
  } finally {
    mockRpcImpl = prevRpc;
  }
});
