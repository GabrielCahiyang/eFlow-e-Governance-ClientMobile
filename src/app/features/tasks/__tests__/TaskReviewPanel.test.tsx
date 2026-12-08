import { beforeEach, expect, jest, test } from "@jest/globals";
import { AppState } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { TaskReviewPanel } from "../TaskReviewPanel";
import { ToastProvider } from "../../../components/ui/Toast";
import {
  fetchTaskSubmissions,
  fetchSubmissionAttachments,
} from "../../../../core/web/app/features/reviews/services/reviewService";
import { fetchTaskCashBlockers } from "../../../../core/web/app/features/budget/services/taskCashClearanceService";
import { verifyTask } from "../../../../core/web/app/features/tasks/services/taskService";
import {
  advanceWorkflowToken,
  fetchActiveEntityStates,
  fetchEntityApprovalJourney,
} from "../../../../core/web/app/features/workflows/services/workflowService";
import { confirmAction } from "../../../shared/confirm";
import type { Task } from "../../../../core/web/app/features/tasks/taskTypes";
import type { ReviewSubmission } from "../../../../core/web/app/features/reviews/types";
jest.mock("../../budget/workFinancialClearance", () => ({ assertWorkAcceptanceAvailable: jest.fn(async () => {}) }));
jest.mock(
  "../../../../core/web/app/features/workflows/services/workflowService",
  () => ({
    WORKFLOWS_CHANGED_EVENT: "eflow:workflows-changed",
    fetchActiveEntityStates: jest.fn(async () => ({})),
    fetchEntityApprovalJourney: jest.fn(async () => null),
    advanceWorkflowToken: jest.fn(),
    resubmitWorkflowInstance: jest.fn(),
  }),
);

let mockActor = "reviewer";
let mockCurrent: Task;
jest.mock("../../authentication", () => ({
  useAuth: () => ({ profile: { id: mockActor, role: "member" } }),
}));
jest.mock(
  "../../../../core/web/app/features/reviews/services/reviewService",
  () => ({
    fetchTaskSubmissions: jest.fn(),
    fetchSubmissionAttachments: jest.fn(),
  }),
);
jest.mock(
  "../../../../core/web/app/features/budget/services/taskCashClearanceService",
  () => ({ fetchTaskCashBlockers: jest.fn() }),
);
jest.mock(
  "../../../../core/web/app/features/tasks/services/taskService",
  () => ({ verifyTask: jest.fn() }),
);
jest.mock(
  "../../../../core/web/app/features/tasks/services/taskMapper",
  () => ({ rowToTask: () => mockCurrent }),
);
jest.mock("../../../../platform/supabase", () => ({
  supabase: {
    channel: () => {
      const channel = { on: () => channel, subscribe: () => channel };
      return channel;
    },
    removeChannel: async () => "ok",
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        is: () => q,
        single: async () => ({ data: {} }),
      };
      return q;
    },
  },
}));
jest.mock("../../../../platform/webRuntime", () => ({
  nativeWindow: {
    dispatchEvent: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  },
}));
jest.mock("../taskEvidence", () => ({
  assertEvidenceActor: jest.fn(async () => {}),
}));
jest.mock("../../../shared/confirm", () => ({ confirmAction: jest.fn() }));
const task = {
  id: "root",
  reviewerId: "reviewer",
  status: "for_review",
  latestSubmission: { id: "v1" },
} as Task;
const pending = {
  id: "v1",
  version: 1,
  taskId: "root",
  submitterId: "worker",
  submitterName: "QA worker",
  note: "Safe work",
  status: "pending",
  submittedAt: 10,
} as ReviewSubmission;

beforeEach(() => {
  jest.clearAllMocks();
  jest
    .spyOn(AppState, "addEventListener")
    .mockReturnValue({ remove: jest.fn() });
  mockActor = "reviewer";
  mockCurrent = task;
  jest.mocked(fetchTaskSubmissions).mockResolvedValue([pending]);
  jest.mocked(fetchSubmissionAttachments).mockResolvedValue([]);
  jest.mocked(fetchTaskCashBlockers).mockResolvedValue([]);
  jest.mocked(fetchActiveEntityStates).mockResolvedValue({});
  jest.mocked(fetchEntityApprovalJourney).mockResolvedValue(null);
  jest.mocked(confirmAction).mockResolvedValue(true);
});

test.each([true, false])(
  "an independent decision confirms only the exact submission, approval %s",
  async (approve) => {
    const onSaved = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const reason = approve ? "" : "Recheck the fixture note";
    jest.mocked(verifyTask).mockImplementationOnce(async () => {
      jest.mocked(fetchTaskSubmissions).mockResolvedValue([
        {
          ...pending,
          status: approve ? "approved" : "changes_requested",
          decidedBy: "reviewer",
          decisionFeedback: reason,
        },
      ]);
    });
    await render(
      <TaskReviewPanel
        task={task}
        initialSubmissionId="v1"
        onSaved={onSaved}
        readOnly={false}
      />,
    );
    const button = approve ? "Approve work" : "Request changes";
    await waitFor(() =>
      expect(screen.getByRole("button", { name: button })).toBeOnTheScreen(),
    );
    if (!approve) {
      expect(screen.getByRole("button", { name: button })).toBeDisabled();
      await fireEvent.changeText(
        screen.getByLabelText("Feedback (required when requesting changes)"),
        reason,
      );
    }
    await waitFor(() =>
      expect(screen.getByRole("button", { name: button })).toBeEnabled(),
    );
    await fireEvent.press(screen.getByRole("button", { name: button }));
    await waitFor(() =>
      expect(screen.getByText("Review decision confirmed.")).toBeOnTheScreen(),
    );
    expect(verifyTask).toHaveBeenCalledWith("root", approve, reason);
    expect(fetchSubmissionAttachments).toHaveBeenCalledWith("root", "v1");
    expect(onSaved).toHaveBeenCalledTimes(1);
  },
);

test("the original worker can read the returned feedback but cannot decide their own submission", async () => {
  mockActor = "worker";
  const workerTask = { ...task, reviewerId: "worker" };
  const view = await render(
    <TaskReviewPanel
      task={workerTask}
      initialSubmissionId="v1"
      onSaved={async () => {}}
      readOnly={false}
    />,
  );
  await waitFor(() =>
    expect(
      screen.getByText("An independent reviewer must decide your submission."),
    ).toBeOnTheScreen(),
  );
  expect(screen.queryByRole("button", { name: "Approve work" })).toBeNull();
  jest.mocked(fetchTaskSubmissions).mockResolvedValue([
    {
      ...pending,
      status: "changes_requested",
      decisionFeedback: "Recheck the fixture note",
      decidedByName: "QA reviewer",
    },
  ]);
  await view.rerender(
    <TaskReviewPanel
      task={{ ...workerTask, updatedAt: 20, status: "changes_requested" }}
      initialSubmissionId="v1"
      onSaved={async () => {}}
      readOnly={false}
    />,
  );
  await waitFor(() =>
    expect(screen.getByText("Recheck the fixture note")).toBeOnTheScreen(),
  );
  expect(screen.getByText("QA reviewer")).toBeOnTheScreen();
  expect(verifyTask).not.toHaveBeenCalled();
});

test("keeps clearance blocker notice rendered while background finance recheck runs", async () => {
  const openBlocker = { request: { id: "req-open", status: "requested" } };
  jest.mocked(fetchTaskCashBlockers).mockResolvedValueOnce([
    openBlocker as never,
  ]);
  await render(
    <TaskReviewPanel
      task={task}
      initialSubmissionId="v1"
      onSaved={async () => {}}
      readOnly={false}
    />,
  );
  expect(
    await screen.findByText("Accepting the work unlocks required receipts. Outstanding cash still blocks final completion."),
  ).toBeOnTheScreen();

  let resolveClearance!: (value: unknown[]) => void;
  jest.mocked(fetchTaskCashBlockers).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveClearance = resolve;
      }) as never,
  );

  const { nativeWindow } = require("../../../../platform/webRuntime") as {
    nativeWindow: {
      addEventListener: (event: string, cb: (e?: unknown) => void) => void;
    };
  };
  const listeners = jest
    .mocked(nativeWindow.addEventListener)
    .mock.calls.filter(([event]) => event === "eflow:finance-updated")
    .map(([, cb]) => cb);
  expect(listeners.length).toBeGreaterThan(0);

  await act(async () => {
    listeners.forEach((cb) => cb({ detail: { taskId: "root" } }));
  });
  await waitFor(() =>
    expect(fetchTaskCashBlockers).toHaveBeenCalledTimes(2),
  );

  expect(
    screen.getByText("Accepting the work unlocks required receipts. Outstanding cash still blocks final completion."),
  ).toBeOnTheScreen();
  expect(screen.queryByLabelText("Checking cash clearance")).toBeNull();

  await act(async () => {
    resolveClearance([openBlocker]);
  });
});

test("uses dynamic WorkflowActionBar and ApprovalStageBadgeButton when task_submission token canAct", async () => {
  const onSaved = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
  jest.mocked(fetchActiveEntityStates).mockResolvedValue({
    root: {
      instanceId: "inst-task-1",
      workflowKey: "task_review_flow",
      workflowName: "Task Output Review",
      instanceStatus: "in_progress",
      tokenId: "tok-stage-1",
      nodeId: "n-1",
      nodeLabel: "Project Lead Review",
      targetRoleKey: "project_lead",
      targetRoleLabel: "Project Lead",
      approvalPolicy: "any_one",
      approvalsRecorded: 0,
      approvalsRequired: 1,
      dueAt: "2026-11-20T02:00:00Z",
      canAct: true,
      canReturn: true,
      canReject: false,
      currentStepIndex: 1,
      totalSteps: 2,
      completedSteps: 0,
      currentAssignees: ["Custom Approver"],
      nextNodeLabel: "Office Head Seal",
      nextRoleLabel: "Office Head",
      nextAssignees: ["Marco Reyes"],
    },
  });
  jest.mocked(advanceWorkflowToken).mockResolvedValue({
    instanceId: "inst-task-1",
    status: "in_progress",
  });

  await render(
    <ToastProvider>
      <TaskReviewPanel
        task={{ ...task, title: "Drainage Inspection" }}
        initialSubmissionId="v1"
        onSaved={onSaved}
        readOnly={false}
      />
    </ToastProvider>,
  );

  expect(await screen.findByText("Project Lead Review")).toBeOnTheScreen();
  expect(screen.getByText("Stage 1/2 · Project Lead Review")).toBeOnTheScreen();
  expect(screen.getByText("Due 11/20/2026, 10:00 AM")).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole("button", { name: "Approve" }));

  await waitFor(() =>
    expect(advanceWorkflowToken).toHaveBeenCalledWith(
      "tok-stage-1",
      "approve",
      "",
    ),
  );
  expect(verifyTask).not.toHaveBeenCalled();
  expect(
    await screen.findByText("Stage approved — forwarded to next approver."),
  ).toBeOnTheScreen();
  expect(onSaved).toHaveBeenCalledTimes(1);
});

test("shows read-only waiting status when task_submission workflow is awaiting another stage", async () => {
  jest.mocked(fetchActiveEntityStates).mockResolvedValue({
    root: {
      instanceId: "inst-task-2",
      workflowKey: "task_review_flow",
      workflowName: "Task Output Review",
      instanceStatus: "in_progress",
      tokenId: null,
      nodeId: "n-2",
      nodeLabel: "Office Head Seal",
      targetRoleKey: "head",
      targetRoleLabel: "Office Head",
      approvalPolicy: "any_one",
      approvalsRecorded: 0,
      approvalsRequired: 1,
      dueAt: null,
      canAct: false,
      canReturn: false,
      canReject: false,
      currentStepIndex: 2,
      totalSteps: 2,
      completedSteps: 1,
      currentAssignees: ["Marco Reyes"],
      nextNodeLabel: null,
      nextRoleLabel: null,
      nextAssignees: [],
    },
  });

  await render(
    <TaskReviewPanel
      task={task}
      initialSubmissionId="v1"
      onSaved={async () => {}}
      readOnly={false}
    />,
  );

  expect(await screen.findByText("Approval in progress")).toBeOnTheScreen();
  expect(
    screen.getByText(/Currently awaiting Office Head Seal \(Marco Reyes\)/),
  ).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Approve work" })).toBeNull();
});

test("legacy verifyTask confirms multi-stage Stage-1 handoff without false failure when reviewer_id advances", async () => {
  const onSaved = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
  jest.mocked(verifyTask).mockImplementationOnce(async () => {
    // Stage 1 succeeds: submission stays 'pending' while reviewerId advances to Stage-2 Head.
    mockCurrent = { ...task, status: "for_review", reviewerId: "head-stage-2" };
  });

  await render(
    <ToastProvider>
      <TaskReviewPanel
        task={task}
        initialSubmissionId="v1"
        onSaved={onSaved}
        readOnly={false}
      />
    </ToastProvider>,
  );

  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Approve work" })).toBeEnabled(),
  );
  await fireEvent.press(screen.getByRole("button", { name: "Approve work" }));

  expect(
    await screen.findByText("Stage approved — forwarded to next approver."),
  ).toBeOnTheScreen();
  expect(
    screen.queryByText(/The selected decision could not be confirmed/),
  ).toBeNull();
  expect(onSaved).toHaveBeenCalledTimes(1);
});
