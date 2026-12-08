import { beforeEach, expect, jest, test } from "@jest/globals";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { ToastProvider } from "../../../components/ui/Toast";
import { FiscalBudgetLockBanner } from "../FiscalBudgetLockBanner";
import { WorkCashPoolsSection } from "../WorkCashPoolsSection";
import { AssignmentReceiptReviewsCard } from "../AssignmentReceiptReviewsCard";
import type {
  PendingAssignmentReceiptReview,
  TaskCashPools,
  TaskFundingContext,
  WorkCashAssignment,
} from "../../../../core/web/app/features/budget/types";
import type { WorkflowBudgetMonetaryLockStatus } from "../../../../core/web/app/features/workflows/types";
import type { PickedFile } from "../../../../platform/files";

const mockAssignWorkCash = jest.fn(async (_input: unknown) => "assign-new-1");
const mockRecallWorkCash = jest.fn(async (_input: unknown) => "recalled-1");
const mockRecordAssignmentReceipt = jest.fn(async (_input: unknown) => "rcpt-new-1");
const mockSubmitSubtaskCashClearance = jest.fn(async (_input: unknown) => ({
  submittedCount: 1,
  totalSpent: 450.25,
  totalReturnedToPool: 50,
  autoCompleted: false,
}));
const mockDeleteAssignmentReceipt = jest.fn(async (_input: unknown) => undefined);
const mockCreateSignedUrl = jest.fn(
  async (_kind: unknown, _path: unknown) => "https://example.test/signed-receipt.jpg",
);
const mockDecideReview = jest.fn(async (_input: unknown) => ({
  assignmentId: "assign-1",
  approved: true,
  autoCompleted: true,
}));
const mockOpenFileUrl = jest.fn(async (resolveUrl: () => Promise<string>) => {
  await resolveUrl();
  return true;
});
const mockPickedFile: PickedFile = {
  uri: "file:///tmp/receipt-1.jpg",
  name: "receipt-1.jpg",
  type: "image/jpeg",
  size: 120_000,
  arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
};
const mockChooseFiles = jest.fn(async () => [mockPickedFile]);
const mockAsServiceFile = jest.fn(async (file: PickedFile) => ({
  name: file.name,
  type: file.type,
  size: file.size,
}));

jest.mock("../../../../platform/files", () => ({
  chooseFiles: (...args: unknown[]) => mockChooseFiles(...(args as [])),
  asServiceFile: (file: PickedFile) => mockAsServiceFile(file),
  openFileUrl: (resolveUrl: () => Promise<string>) => mockOpenFileUrl(resolveUrl),
}));

jest.mock("../../../shared/AccountActionAccess", () => ({
  useAccountActionAccess: () => jest.fn(),
}));

jest.mock(
  "../../../../core/web/app/features/budget/services/budgetSectionService",
  () => ({
    fetchBudgetSections: jest.fn(async () => ({
      perReceiptLimit: 1000,
      allowReceiptLimitOverride: false,
    })),
  }),
);

jest.mock(
  "../../../../core/web/app/features/office-petty-cash/services/officeCash",
  () => ({
    loadOfficeCash: jest.fn(async () => ({
      receiptLimit: 1000,
      allowReceiptOverride: false,
    })),
  }),
);

jest.mock(
  "../../../../core/web/app/features/budget/services/workCashAssignmentService",
  () => ({
    assignWorkCash: (input: unknown) => mockAssignWorkCash(input),
    recallWorkCash: (input: unknown) => mockRecallWorkCash(input),
    recordAssignmentReceipt: (input: unknown) => mockRecordAssignmentReceipt(input),
    submitSubtaskCashClearance: (input: unknown) =>
      mockSubmitSubtaskCashClearance(input),
    deleteAssignmentReceipt: (input: unknown) => mockDeleteAssignmentReceipt(input),
    createAssignmentReceiptSignedUrl: (kind: unknown, path: unknown) =>
      mockCreateSignedUrl(kind, path),
    decideAssignmentReceiptReview: (input: unknown) => mockDecideReview(input),
  }),
);

beforeEach(() => {
  mockAssignWorkCash.mockClear();
  mockRecallWorkCash.mockClear();
  mockRecordAssignmentReceipt.mockClear();
  mockSubmitSubtaskCashClearance.mockClear();
  mockDeleteAssignmentReceipt.mockClear();
  mockCreateSignedUrl.mockClear();
  mockDecideReview.mockClear();
  mockOpenFileUrl.mockClear();
  mockChooseFiles.mockClear();
  mockAsServiceFile.mockClear();
});

test("FiscalBudgetLockBanner renders Locked status, Rule 6 monetary limits, synced approval thresholds, and Draft status", async () => {
  const lockStatus: WorkflowBudgetMonetaryLockStatus = {
    locked: true,
    fiscalYear: 2026,
    lockedBudgets: [
      {
        budgetId: "fb-1",
        orgId: "office-1",
        orgName: "Engineering Office",
        fiscalYear: 2026,
        status: "locked",
        pettyCashLimit: 30000,
        perReceiptLimit: 5000,
        allowReceiptLimitOverride: true,
        liquidationDueDays: 15,
        approvalFlowThresholds: {
          petty_cash_request: [
            {
              nodeKey: "cond-1",
              label: "Mayor countersign",
              field: "amount",
              op: "gte",
              value: 10000,
            },
          ],
        },
        lastWorkflowThresholdSyncAt: "2026-12-08T02:15:00Z",
      },
    ],
    unlockedBudgets: [],
    officePettyCashCap: 30000,
    perReceiptLimit: 5000,
    allowReceiptLimitOverride: true,
    liquidationDueDays: 15,
    publishedThresholds: {},
  };

  const view = await render(
    <FiscalBudgetLockBanner
      orgId="office-1"
      fiscalYear={2026}
      summary={{
        status: "locked",
        approved: 250000,
        available: 120000,
        perReceiptLimit: 5000,
        allowReceiptLimitOverride: true,
        liquidationDueDays: 15,
      }}
      monetaryLock={lockStatus}
    />,
  );

  expect(screen.getByText("Locked")).toBeOnTheScreen();
  expect(screen.getByText("Rule 6 single-source lock active")).toBeOnTheScreen();
  expect(screen.getByText("₱30,000.00")).toBeOnTheScreen();
  expect(screen.getByText("₱5,000.00 · override w/ reason")).toBeOnTheScreen();
  expect(screen.getByText("15 days")).toBeOnTheScreen();
  expect(
    screen.getByText("Task cash requests · Mayor countersign"),
  ).toBeOnTheScreen();
  expect(screen.getByText("≥ ₱10,000.00")).toBeOnTheScreen();
  expect(screen.getByText("12/08/2026, 10:15 AM")).toBeOnTheScreen();

  await view.rerender(
    <FiscalBudgetLockBanner
      orgId="office-1"
      fiscalYear={2026}
      summary={{ status: "draft", perReceiptLimit: 3000 }}
      monetaryLock={null}
    />,
  );

  expect(screen.getByText("Draft")).toBeOnTheScreen();
  expect(
    screen.getByText("Draft fiscal budget · editable on Web"),
  ).toBeOnTheScreen();
  expect(
    screen.getByText(
      "Cash requests stay closed until this fiscal budget is locked on Web.",
    ),
  ).toBeOnTheScreen();
});

test("WorkCashPoolsSection displays centavo pool balances and lets the Task Lead assign cash to a subtask", async () => {
  const onChanged = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const pools: TaskCashPools = {
    canAssignCash: true,
    completionSubmitted: false,
    taskCashReleases: [
      {
        requestId: "req-1",
        requestNumber: 7,
        purpose: "Field supplies",
        status: "released",
        sourceLabels: ["Supplies"],
        fundingLines: [
          {
            allocationLineId: "line-1",
            amount: 2000.5,
            sourceName: "Supplies",
            unassignedAmount: 1500.25,
            assignedToTask: 0,
            assignedToSubtasks: 500.25,
            recordedReceiptsTotal: 0,
          },
        ],
        releasedAmount: 2000.5,
        assignedToTask: 0,
        assignedToSubtasks: 500.25,
        unassignedAmount: 1500.25,
        recordedReceiptsTotal: 0,
        liquidationDueAt: null,
        holderId: "lead-1",
        holderName: "Task Lead",
        isCurrentHolder: true,
        acknowledged: true,
      },
    ],
    officePettyCashReleases: [],
    assignments: [],
    totals: {
      cashOnHandTask: 2000.5,
      cashOnHandAssigned: 500.25,
      cashOnHandUnassigned: 1500.25,
      officePettyCashOnHand: 0,
      officePettyCashAssigned: 0,
      subtaskTaskCashAssigned: 500.25,
      subtaskOfficePettyCashAssigned: 0,
      unrequestedBudget: 0,
    },
  };
  const context: TaskFundingContext = {
    funded: true,
    taskId: "task-1",
    taskBudget: 5000,
    available: 2999.5,
    taskLeaderId: "lead-1",
    canManageDistribution: true,
    lines: [],
    subtaskBudgets: [
      {
        id: "sub-1",
        title: "Print flyers",
        amount: 1000,
        returnable: 1000,
        hasHistory: false,
        finished: false,
        blocked: false,
      },
    ],
    cashPools: pools,
  };

  await render(
    <ToastProvider>
      <WorkCashPoolsSection
        actor="lead-1"
        orgId="office-1"
        taskTitle="Barangay Forum"
        context={context}
        pools={pools}
        readOnly={false}
        workFinished={false}
        completionSubmitted={false}
        onChanged={onChanged}
      />
    </ToastProvider>,
  );

  expect(screen.getByText("₱2,000.50")).toBeOnTheScreen();
  expect(screen.getByText("₱1,500.25")).toBeOnTheScreen();
  expect(screen.getByText("₱1,500.25 / ₱2,000.50")).toBeOnTheScreen();

  await fireEvent.press(
    screen.getByRole("button", { name: "Assign cash on hand" }),
  );
  expect(await screen.findByText("Available for target")).toBeOnTheScreen();

  // Over-ceiling check uses exact centavo validation
  await fireEvent.changeText(screen.getByLabelText("Amount (PHP)"), "1500.26");
  expect(
    screen.getByText(/Amount exceeds the ₱1,500\.25 available/),
  ).toBeOnTheScreen();

  // Valid centavo entry submits to assign_work_cash
  await fireEvent.changeText(screen.getByLabelText("Amount (PHP)"), "500.25");
  await fireEvent.changeText(
    screen.getByLabelText("Distribution note (optional)"),
    "Venue handouts",
  );
  await fireEvent.press(screen.getByRole("button", { name: "Assign cash" }));

  await waitFor(() => expect(mockAssignWorkCash).toHaveBeenCalledTimes(1));
  expect(mockAssignWorkCash).toHaveBeenCalledWith(
    expect.objectContaining({
      taskId: "task-1",
      sourceKind: "task_cash_release",
      sourceRequestId: "req-1",
      allocationLineId: "line-1",
      amount: 500.25,
      note: "Venue handouts",
    }),
  );
  expect(onChanged).toHaveBeenCalledTimes(1);
});

test("Subtask assignee logs an assignment receipt and submits directly to Accounting", async () => {
  const onChanged = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const assignment: WorkCashAssignment = {
    id: "assign-sub-1",
    sourceKind: "task_cash_release",
    sourceRequestId: "req-1",
    allocationLineId: "line-1",
    sourceLabel: "Supplies · FR-00007",
    sourceOrgId: "office-1",
    fundingLines: [
      {
        allocationLineId: "line-1",
        amount: 500.25,
        sourceName: "Supplies",
      },
    ],
    taskId: "task-1",
    subtaskId: "sub-1",
    subtaskTitle: "Print flyers",
    amount: 500.25,
    recordedSpent: 0,
    unspentAmount: 500.25,
    status: "active",
    receiptReviewStatus: "open",
    returnedToPoolAmount: 0,
    note: "Handouts printing",
    assignedBy: "lead-1",
    assignedByName: "Task Lead",
    canLogReceipt: true,
    canRecall: false,
    receipts: [],
  };
  const pools: TaskCashPools = {
    canAssignCash: false,
    completionSubmitted: true,
    taskCashReleases: [],
    officePettyCashReleases: [],
    assignments: [assignment],
    totals: {
      cashOnHandTask: 0,
      cashOnHandAssigned: 500.25,
      cashOnHandUnassigned: 0,
      officePettyCashOnHand: 0,
      officePettyCashAssigned: 0,
      subtaskTaskCashAssigned: 500.25,
      subtaskOfficePettyCashAssigned: 0,
      unrequestedBudget: 0,
    },
  };
  const context: TaskFundingContext = {
    funded: true,
    taskId: "task-1",
    subtaskId: "sub-1",
    taskBudget: 5000,
    available: 0,
    taskLeaderId: "lead-1",
    lines: [],
    cashPools: pools,
  };

  await render(
    <ToastProvider>
      <WorkCashPoolsSection
        actor="member-2"
        orgId="office-1"
        taskTitle="Barangay Forum"
        subtaskId="sub-1"
        context={context}
        pools={pools}
        readOnly={false}
        workFinished={false}
        completionSubmitted={true}
        onChanged={onChanged}
      />
    </ToastProvider>,
  );

  expect(screen.getByText("Assigned cash on hand")).toBeOnTheScreen();
  expect(screen.getAllByText("₱500.25").length).toBeGreaterThanOrEqual(2);

  await fireEvent.press(screen.getByRole("button", { name: "Log receipt" }));
  expect(await screen.findByText("Log assignment receipt")).toBeOnTheScreen();

  await fireEvent.changeText(
    screen.getByLabelText("Vendor or payee"),
    "QuickPrint Hub",
  );
  await fireEvent.changeText(
    screen.getByLabelText("OR / receipt number (optional)"),
    "OR-8812",
  );
  await fireEvent.changeText(screen.getByLabelText("Amount (PHP)"), "450.25");
  await fireEvent.changeText(
    screen.getByLabelText("Purchase description"),
    "Printed 200 event flyers",
  );
  await fireEvent.press(
    screen.getByRole("button", { name: "Attach receipt file" }),
  );
  expect(await screen.findByText("receipt-1.jpg")).toBeOnTheScreen();

  await fireEvent.press(
    screen.getByRole("button", { name: "Save & submit to Accounting" }),
  );

  await waitFor(() =>
    expect(mockRecordAssignmentReceipt).toHaveBeenCalledTimes(1),
  );
  expect(mockRecordAssignmentReceipt).toHaveBeenCalledWith(
    expect.objectContaining({
      actor: "member-2",
      vendor: "QuickPrint Hub",
      receiptNumber: "OR-8812",
      amount: 450.25,
      description: "Printed 200 event flyers",
    }),
  );
  expect(mockSubmitSubtaskCashClearance).toHaveBeenCalledWith(
    expect.objectContaining({
      taskId: "task-1",
      subtaskId: "sub-1",
    }),
  );
  expect(onChanged).toHaveBeenCalledTimes(1);
});

test("AssignmentReceiptReviewsCard enforces independent SoD, opens signed receipts, and approves/rejects cleanly", async () => {
  const onChanged = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const reviewItems: PendingAssignmentReceiptReview[] = [
    {
      assignmentId: "assign-1",
      orgId: "office-1",
      taskId: "task-1",
      taskTitle: "Barangay Forum",
      subtaskId: "sub-1",
      subtaskTitle: "Print flyers",
      sourceKind: "task_cash_release",
      sourceLabel: "Supplies · FR-00007",
      amount: 450.25,
      returnedToPoolAmount: 50,
      submittedAt: "2026-12-08T03:30:00Z",
      submittedBy: "member-2",
      submittedByName: "Ana Santos",
      submissionNote: "All flyers delivered",
      workAccepted: true,
      canDecide: true,
      receipts: [
        {
          id: "rcpt-1",
          vendor: "QuickPrint Hub",
          receiptNumber: "8812",
          receiptDate: "2026-12-08",
          description: "200 flyers",
          amount: 450.25,
          fileName: "receipt-1.jpg",
          filePath: "office-1/req-1/assignments/assign-1/receipt-1.jpg",
          mimeType: "image/jpeg",
          uploadedByName: "Ana Santos",
        },
      ],
    },
    {
      assignmentId: "assign-blocked",
      orgId: "office-1",
      taskId: "task-2",
      taskTitle: "Self-uploaded check",
      subtaskId: null,
      subtaskTitle: null,
      sourceKind: "office_petty_cash",
      sourceLabel: "Revolving petty cash",
      amount: 200,
      returnedToPoolAmount: 0,
      submittedAt: "2026-12-08T04:00:00Z",
      submittedBy: "acct-1",
      submittedByName: "Self User",
      submissionNote: "",
      workAccepted: false,
      canDecide: false,
      receipts: [],
    },
  ];

  await render(
    <ToastProvider>
      <AssignmentReceiptReviewsCard
        items={reviewItems}
        canSettle={true}
        onChanged={onChanged}
      />
    </ToastProvider>,
  );

  expect(screen.getByText("Subtask & work receipt reviews")).toBeOnTheScreen();
  expect(screen.getByText("2 pending")).toBeOnTheScreen();
  expect(screen.getByText("₱450.25")).toBeOnTheScreen();
  expect(screen.getByText("₱50.00")).toBeOnTheScreen();
  expect(screen.getByText("12/08/2026, 11:30 AM")).toBeOnTheScreen();
  expect(
    screen.getByText(
      "Independent Accounting Officer review is required to decide this receipt package.",
    ),
  ).toBeOnTheScreen();

  // Open signed receipt URL
  await fireEvent.press(
    screen.getByRole("button", {
      name: "Open assignment receipt QuickPrint Hub",
    }),
  );
  await waitFor(() =>
    expect(mockCreateSignedUrl).toHaveBeenCalledWith(
      "task_cash_release",
      "office-1/req-1/assignments/assign-1/receipt-1.jpg",
    ),
  );

  // Approve independent package
  await fireEvent.press(
    screen.getByRole("button", { name: "Approve receipts" }),
  );
  await fireEvent.press(
    await screen.findByRole("button", { name: "Confirm approval" }),
  );
  await waitFor(() => expect(mockDecideReview).toHaveBeenCalledTimes(1));
  expect(mockDecideReview).toHaveBeenCalledWith({
    assignmentId: "assign-1",
    taskId: "task-1",
    subtaskId: "sub-1",
    approve: true,
    reason: undefined,
  });

  // Request corrections requires written reason
  await fireEvent.press(
    screen.getByRole("button", { name: "Request corrections" }),
  );
  await fireEvent.changeText(
    await screen.findByLabelText("Correction reason"),
    "Receipt image is blurred; re-upload clear OR photo",
  );
  await fireEvent.press(
    screen.getByRole("button", { name: "Send corrections" }),
  );
  await waitFor(() => expect(mockDecideReview).toHaveBeenCalledTimes(2));
  expect(mockDecideReview).toHaveBeenLastCalledWith({
    assignmentId: "assign-1",
    taskId: "task-1",
    subtaskId: "sub-1",
    approve: false,
    reason: "Receipt image is blurred; re-upload clear OR photo",
  });
});
