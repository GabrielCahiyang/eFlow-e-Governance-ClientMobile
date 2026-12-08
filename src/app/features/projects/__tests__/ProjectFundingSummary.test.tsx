import { expect, jest, test } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { ProjectFundingSummary } from "../ProjectFundingSummary";

jest.mock("../../authentication", () => ({
  useAuth: () => ({ profile: { id: "head-a" } }),
}));
jest.mock("../../budget", () => ({ useOfficeFinanceUpdates: () => {} }));
jest.mock("../subscriptions", () => ({ netProjectUpdates: () => () => {} }));
jest.mock("../../../../platform/supabase", () => ({
  supabase: {
    rpc: async () => ({
      data: {
        project: { id: "project-a", org_id: "office-a" },
        total: 50000,
        allocated: 45000,
        unallocated: 5000,
        released: 10000,
        spent: 8000,
      },
      error: null,
    }),
  },
}));
jest.mock(
  "../../../../core/web/app/features/projects/services/projectLifecycleService",
  () => ({
    fetchProjectCompletionReadiness: jest.fn(async () => ({
      projectId: "project-a",
      canComplete: false,
      blockers: [
        {
          id: "cap-a",
          taskId: "task-a",
          title: "Print handouts",
          kind: "funding",
          status: "unused_subtask_funding",
          amount: 6000,
        },
        {
          id: "project-a",
          kind: "funding",
          status: "release_required",
          unusedFunding: { unallocated: 5000, taskAllocations: [] },
        },
      ],
    })),
    fetchProjectFinancialCloseoutSummary: jest.fn(async () => null),
  }),
);

test("closeout names the subtask that holds unused funding and links to the correct funding views", async () => {
  const navigate = jest.fn();
  await render(
    <ProjectFundingSummary
      projectId="project-a"
      workspaceId="workspace-a"
      showCloseout
      navigate={navigate}
    />,
  );
  expect(await screen.findByText("Print handouts")).toBeOnTheScreen();
  expect(screen.getByText("Unused subtask funding")).toBeOnTheScreen();
  expect(
    screen.getByText("Return unused funding before completion"),
  ).toBeOnTheScreen();
  expect(
    screen.queryByText("The project is ready to complete from Project options."),
  ).toBeNull();
  await fireEvent.press(
    screen.getByRole("button", { name: "Open task funding" }),
  );
  expect(navigate).toHaveBeenCalledWith({
    name: "task",
    id: "task-a",
    projectId: "project-a",
    workspaceId: "workspace-a",
    view: "budget",
  });
  expect(
    screen.queryByRole("button", { name: "Open project budget in eFlow Web" }),
  ).toBeNull();
});

test("renders centavo-exact financial closeout summary when returned budget data is loaded", async () => {
  const { fetchProjectFinancialCloseoutSummary } = require("../../../../core/web/app/features/projects/services/projectLifecycleService");
  jest.mocked(fetchProjectFinancialCloseoutSummary).mockResolvedValueOnce({
    projectId: "project-closed",
    projectTitle: "Bridge Paint",
    status: "completed",
    fundingNotRequired: false,
    budgetBeforeActivation: 50000,
    supplementalBudgetAdded: 0,
    totalCertifiedBudget: 50000,
    actualSpent: 35000,
    returnedToOfficeBudget: 15000,
    allocatedToTasks: 50000,
    unreturnedBalance: 0,
    unusedTaskAllocations: 0,
    taskCashReleased: 0,
    taskCashReturned: 0,
    outstandingAdvances: 0,
    isFullyReconciled: true,
    sources: [],
  });
  await render(
    <ProjectFundingSummary
      projectId="project-closed"
      projectStatus="completed"
      workspaceId="workspace-a"
      navigate={jest.fn()}
    />,
  );
  expect(
    await screen.findByText(
      "Certified (₱50,000.00) = Actual spent (₱35,000.00) + Returned (₱15,000.00)",
    ),
  ).toBeOnTheScreen();
});
