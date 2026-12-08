import { expect, jest, test } from "@jest/globals";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { ActionInbox } from "../ActionInbox";
import {
  markRecentNotificationRead,
  type Notification,
} from "../../../../core/web/app/services/notificationService";
import { fetchInboxUpdatePage, markAllInboxUpdatesRead } from "../inboxUpdates";
import { confirmAction } from "../../../shared/confirm";
import { getAssignedIndependentReviews } from "../../../../core/web/app/features/budget/services/independentReviewService";
import type { Task } from "../../../../core/web/app/features/tasks/taskTypes";
import type { SectionListProps } from "react-native";
import { fetchAssignedSubtaskReviews } from "../../tasks/assignedSubtaskReviews";
import { fetchWorkTree } from "../../../../core/web/app/features/nested-work/services/workTreeService";
import {
  fetchMyPendingWorkflowApprovals,
  fetchMySubmittedWorkflowInstances,
} from "../../../../core/web/app/features/workflows/services/workflowService";
import {
  listPendingProjectApprovals,
  listPendingProjectCompletionReviews,
} from "../../../../core/web/app/features/projects/services/projectLifecycleService";
import { fetchPendingProjectFundingCertifications } from "../../budget/projectFundingCertificationService";
import type { PendingWorkflowApproval } from "../../../../core/web/app/features/workflows/types";

jest.mock(
  "../../../../core/web/app/features/workflows/services/workflowService",
  () => ({
    WORKFLOWS_CHANGED_EVENT: "eflow:workflows-changed",
    fetchActiveEntityStates: jest.fn(async () => ({})),
    fetchMyPendingWorkflowApprovals: jest.fn(async () => []),
    fetchMySubmittedWorkflowInstances: jest.fn(async () => []),
    fetchEntityApprovalJourney: jest.fn(async () => null),
    advanceWorkflowToken: jest.fn(),
    resubmitWorkflowInstance: jest.fn(),
  }),
);
jest.mock(
  "../../../../core/web/app/features/projects/services/projectLifecycleService",
  () => ({
    listPendingProjectApprovals: jest.fn(async () => []),
    listPendingProjectCompletionReviews: jest.fn(async () => []),
    decideNonHeadProjectApproval: jest.fn(async () => ({
      projectId: "proj-1",
      status: "planning",
      projectApprovalStatus: "approved",
    })),
  }),
);
jest.mock("../../budget/projectFundingCertificationService", () => ({
  fetchPendingProjectFundingCertifications: jest.fn(async () => []),
  decideLegacyProjectFundingCertification: jest.fn(async () => {}),
}));

jest.mock("../../tasks/assignedSubtaskReviews", () => ({
  ...jest.requireActual<typeof import("../../tasks/assignedSubtaskReviews")>("../../tasks/assignedSubtaskReviews"),
  fetchAssignedSubtaskReviews: jest.fn(async () => []),
}));
jest.mock("../../../../core/web/app/features/nested-work/services/workTreeService", () => ({
  fetchWorkTree: jest.fn(),
}));

const mockEnd =
  jest.fn<(callback: SectionListProps<unknown>["onEndReached"]) => void>();
jest.mock("../../../components/ui/FolderRefresh", () => {
  const real = jest.requireActual<
    typeof import("../../../components/ui/FolderRefresh")
  >("../../../components/ui/FolderRefresh");
  return {
    ...real,
    RefreshSectionList: (props: SectionListProps<unknown>) => {
      mockEnd(props.onEndReached);
      return <real.RefreshSectionList {...props} />;
    },
  };
});

let mockProfile: { id: string; role: string; org_id?: string } = {
  id: "actor",
  role: "member",
};
jest.mock("../../authentication", () => ({
  useAuth: () => ({ profile: mockProfile }),
}));
jest.mock("../../tasks", () => ({
  useTaskFacts: () => ({ ...mockEmpty, data: mockTasks }),
}));
jest.mock("../../personal-work/WorkFeedProvider", () => ({
  useMobileWorkFeed: () => ({
    ...mockEmpty,
    data: { rows: [], issues: [], unavailable: [] },
  }),
}));
jest.mock("../../../../core/web/app/services/notificationService", () => ({
  markRecentNotificationRead: jest.fn(),
}));
jest.mock("../inboxUpdates", () => ({
  fetchInboxUpdatePage: jest.fn(),
  markAllInboxUpdatesRead: jest.fn(),
}));
jest.mock("../../../shared/confirm", () => ({ confirmAction: jest.fn() }));
jest.mock("../useInboxCounts", () => ({
  useInboxCounts: () => ({
    data: { all: 3, work: 2, messages: 0, finance: 1, collaboration: 0 },
    refresh: async () => {},
    refreshIfStale: async () => {},
  }),
}));
// The native bottom sheet ignores presses under test; render plain options.
jest.mock("../../../components/ui/SelectionSheet", () => ({
  SelectionSheet: ({
    open,
    options,
    onSelect,
  }: React.ComponentProps<
    typeof import("../../../components/ui/SelectionSheet").SelectionSheet
  >) => {
    const { Pressable, Text } = require("react-native");
    return open
      ? options.map((option) => (
          <Pressable
            key={option.id}
            accessibilityRole="radio"
            accessibilityLabel={option.title}
            onPress={() => onSelect(option.id)}
          >
            <Text>{option.title}</Text>
          </Pressable>
        ))
      : null;
  },
}));

jest.mock(
  "../../../../core/web/app/features/budget/services/independentReviewService",
  () => ({
    getAssignedIndependentReviews: jest.fn(),
  }),
);
jest.mock(
  "../../../../core/web/app/features/subtasks/services/subtaskWorkflowService",
  () => ({
    fetchPersonalSubtaskReviews: async () => [],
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
  supabase: { removeChannel: jest.fn() },
}));
const mockEmpty = { data: [], loading: false, refresh: async () => {} };
let mockTasks: Task[] = [];

test("a cash-blocked assigned proposal survives an empty notification feed and opens its exact branch", async () => {
  jest.mocked(getAssignedIndependentReviews).mockResolvedValue([]);
  jest.mocked(fetchAssignedSubtaskReviews).mockResolvedValueOnce([{
    id: "proposal", root_id: "root", node_id: "node", task_title: "Task title",
    subtask_title: "Submit receipts", kind: "completion", submitted_at: "2026-11-14", cash_blocked: true,
  }]);
  jest.mocked(fetchWorkTree).mockResolvedValueOnce({
    root: { id: "root", kind: "office", project: "project" },
    nodes: [{ id: "node", task_id: "root" }],
  } as Awaited<ReturnType<typeof fetchWorkTree>>);
  const navigate = jest.fn();
  await render(<ActionInbox navigate={navigate} initialView="decisions" />);
  expect(await screen.findByText("Task title · Waiting for cash settlement")).toBeOnTheScreen();
  await fireEvent.press(screen.getByText("Submit receipts"));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith(expect.objectContaining({
    name: "task", id: "root", projectId: "project", nodeId: "node",
    recordType: "work_proposal", recordId: "proposal",
  })));
});

test("notifications skip review sources and change read state only after a confirmed write", async () => {
  jest
    .mocked(getAssignedIndependentReviews)
    .mockRejectedValue(new Error("Missing backend prerequisite"));
  jest
    .mocked(fetchInboxUpdatePage)
    .mockResolvedValueOnce({
      items: [
        {
          id: "update",
          title: "Permit assignment",
          message: "New assignment",
          type: "assignment",
          taskId: "root",
          projectId: "project",
          workNodeId: "node",
          read: false,
          createdAt: 1,
        },
      ],
    })
    .mockRejectedValue(new Error("Refresh unavailable"));
  jest
    .mocked(markRecentNotificationRead)
    .mockReset()
    .mockRejectedValueOnce(new Error("Read denied"))
    .mockRejectedValueOnce(new Error("Read denied"))
    .mockResolvedValueOnce(undefined);
  const navigate = jest.fn();
  await render(<ActionInbox navigate={navigate} />);
  expect(await screen.findByText("Permit assignment")).toBeOnTheScreen();
  expect(getAssignedIndependentReviews).not.toHaveBeenCalled();
  expect(screen.queryByText("Awaiting your review")).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Assigned decisions" }),
  ).toBeNull();
  // Tapping the card opens the exact record and marks it read in the
  // background; a failed background write stays silent and keeps the dot.
  const card = screen.getByRole("button", { name: /Permit assignment/ });
  expect(card.props.accessibilityHint).toBe("View subtask");
  await fireEvent.press(card);
  expect(navigate).toHaveBeenCalledWith(
    expect.objectContaining({
      id: "root",
      projectId: "project",
      nodeId: "node",
    }),
  );
  await waitFor(() =>
    expect(markRecentNotificationRead).toHaveBeenCalledTimes(1),
  );
  expect(
    screen.queryByText("We couldn't load this information. Please try again."),
  ).toBeNull();
  expect(screen.getByRole("button", { name: "Mark as read" })).toBeEnabled();
  await fireEvent.press(screen.getByRole("button", { name: "Mark as read" }));
  await waitFor(() =>
    expect(
      screen.getByText("We couldn't load this information. Please try again."),
    ).toBeOnTheScreen(),
  );
  expect(screen.getByRole("button", { name: "Mark as read" })).toBeEnabled();
  await fireEvent.press(screen.getByRole("button", { name: "Mark as read" }));
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Mark as read" })).toBeNull(),
  );
  expect(screen.getByText("Permit assignment")).toBeOnTheScreen();
  expect(markRecentNotificationRead).toHaveBeenLastCalledWith(
    "actor",
    "update",
  );
});

test("the decisions section deduplicates one exact assigned root and excludes the actor's own submission", async () => {
  const assigned = {
    id: "assigned",
    linkedProjectId: "project",
    title: "Independent decision",
    status: "for_review",
    reviewerId: "actor",
    latestSubmission: { submitterId: "worker" },
  } as Task;
  mockTasks = [
    assigned,
    assigned,
    {
      ...assigned,
      id: "self",
      title: "My own evidence",
      latestSubmission: { ...assigned.latestSubmission!, submitterId: "actor" },
    },
  ];
  jest.mocked(getAssignedIndependentReviews).mockResolvedValue([]);
  jest.mocked(fetchInboxUpdatePage).mockResolvedValue({ items: [] });
  const navigate = jest.fn();
  try {
    await render(<ActionInbox navigate={navigate} initialView="decisions" />);
    expect(
      screen.getAllByRole("button", { name: "Independent decision" }),
    ).toHaveLength(1);
    expect(screen.queryByText("My own evidence")).toBeNull();
    await fireEvent.press(
      screen.getByRole("button", { name: "Independent decision" }),
    );
    expect(navigate).toHaveBeenCalledWith({
      name: "task",
      id: "assigned",
      projectId: "project",
      view: "review",
    });
  } finally {
    mockTasks = [];
  }
});

test("older updates append on scroll, retry without duplicates, and survive a read refresh", async () => {
  const update = (id: string, title: string): Notification => ({
    id,
    title,
    message: "Assignment update",
    type: "assignment",
    read: false,
    createdAt: 1,
  });
  const first = update("first", "First update");
  const older = update("older", "Older update");
  const cursor = { createdAt: "2026-11-09T13:30:00+00:00", id: first.id };
  const read = jest
    .mocked(fetchInboxUpdatePage)
    .mockClear()
    .mockImplementation(async (_actor, unread, before) => {
      if (unread)
        return { items: [update("deep-unread", "Unread update from history")] };
      return before
        ? { items: [first, older] }
        : { items: [first], next: cursor };
    });
  jest.mocked(markRecentNotificationRead).mockResolvedValue(undefined);
  await render(<ActionInbox navigate={jest.fn()} />);
  expect(await screen.findByText("First update")).toBeOnTheScreen();
  expect(read).toHaveBeenCalledTimes(1);
  read.mockRejectedValueOnce(new Error("Offline"));
  // Older updates load only on request, never automatically on scroll.
  expect(mockEnd.mock.lastCall?.[0]).toBeUndefined();
  await fireEvent.press(screen.getByRole("button", { name: "View more" }));
  expect(read).toHaveBeenCalledTimes(2);
  expect(screen.getByText("First update")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("Older update")).toBeOnTheScreen();
  expect(screen.getAllByText("First update")).toHaveLength(1);
  expect(read.mock.calls[2]?.[2]).toEqual(cursor);

  await fireEvent.press(
    screen.getAllByRole("button", { name: "Mark as read" })[1],
  );
  await waitFor(() =>
    expect(screen.getAllByRole("button", { name: "Mark as read" })).toHaveLength(
      1,
    ),
  );
  expect(screen.getByText("Older update")).toBeOnTheScreen();
  await fireEvent.press(
    screen.getByRole("button", { name: "Show: All updates" }),
  );
  await fireEvent.press(screen.getByRole("radio", { name: "Unread" }));
  expect(
    await screen.findByText("Unread update from history"),
  ).toBeOnTheScreen();
  expect(screen.queryByText("Older update")).toBeNull();
  expect(read).toHaveBeenLastCalledWith(
    "actor",
    true,
    undefined,
    undefined,
    { category: "all", search: "" },
  );
});

test("type chips load server-filtered pages and combine with Unread", async () => {
  jest.mocked(getAssignedIndependentReviews).mockResolvedValue([]);
  const item = (id: string, title: string, type: string): Notification => ({
    id,
    title,
    message: "",
    type: type as Notification["type"],
    read: false,
    createdAt: 1,
  });
  jest.mocked(fetchInboxUpdatePage).mockReset();
  jest
    .mocked(fetchInboxUpdatePage)
    .mockImplementation(async (_actor, unread, _before, _signal, filters) =>
      unread
        ? { items: [] }
        : filters?.category === "finance"
          ? { items: [item("cash", "Cash approved", "petty_cash_decision")] }
          : {
              items: [
                item("work", "Permit assignment", "assignment"),
                item("cash", "Cash approved", "petty_cash_decision"),
              ],
            },
    );
  await render(<ActionInbox navigate={jest.fn()} />);
  expect(await screen.findByText("Permit assignment")).toBeOnTheScreen();
  expect(screen.getByRole("header", { name: "All updates" })).toBeOnTheScreen();

  await fireEvent.press(
    screen.getByRole("button", { name: "Finance notifications, 1 unread" }),
  );
  expect(await screen.findByText("Finance updates")).toBeOnTheScreen();
  expect(screen.getByText("Cash approved")).toBeOnTheScreen();
  expect(screen.queryByText("Permit assignment")).toBeNull();
  expect(fetchInboxUpdatePage).toHaveBeenCalledWith(
    "actor",
    false,
    undefined,
    undefined,
    { category: "finance", search: "" },
  );

  await fireEvent.press(
    screen.getByRole("button", { name: "Show: All updates" }),
  );
  await fireEvent.press(screen.getByRole("radio", { name: "Unread" }));
  expect(
    await screen.findByText("No unread finance updates"),
  ).toBeOnTheScreen();
  expect(fetchInboxUpdatePage).toHaveBeenCalledWith(
    "actor",
    true,
    undefined,
    undefined,
    { category: "finance", search: "" },
  );

  // Returning to the defaults shows the unfiltered feed again.
  await fireEvent.press(
    screen.getByRole("button", { name: "All notification types, 3 unread" }),
  );
  await fireEvent.press(
    screen.getByRole("button", { name: "Show: Unread" }),
  );
  await fireEvent.press(screen.getByRole("radio", { name: "All updates" }));
  expect(await screen.findByText("Permit assignment")).toBeOnTheScreen();

  // "Read" asks the server for read updates only.
  await fireEvent.press(
    screen.getByRole("button", { name: "Show: All updates" }),
  );
  await fireEvent.press(screen.getByRole("radio", { name: "Read" }));
  // The fixture only has unread rows, so even a stray unread row is kept out.
  expect(await screen.findByText("No read updates")).toBeOnTheScreen();
  expect(screen.queryByText("Permit assignment")).toBeNull();
  expect(fetchInboxUpdatePage).toHaveBeenCalledWith(
    "actor",
    false,
    undefined,
    undefined,
    { category: "all", search: "", readOnly: true },
  );
});

test("review type chips narrow assigned reviews without changing their destinations", async () => {
  mockTasks = [
    {
      id: "assigned",
      linkedProjectId: "project",
      title: "Independent decision",
      status: "for_review",
      reviewerId: "actor",
      latestSubmission: { submitterId: "worker" },
    } as Task,
  ];
  jest.mocked(getAssignedIndependentReviews).mockResolvedValue([]);
  jest.mocked(fetchInboxUpdatePage).mockResolvedValue({ items: [] });
  jest.mocked(fetchAssignedSubtaskReviews).mockResolvedValueOnce([
    {
      id: "proposal",
      root_id: "root",
      node_id: "node",
      task_title: "Task title",
      subtask_title: "Submit receipts",
      kind: "completion",
      submitted_at: "2026-11-14",
      cash_blocked: false,
    },
  ]);
  const navigate = jest.fn();
  try {
    await render(<ActionInbox navigate={navigate} initialView="decisions" />);
    expect(await screen.findByText("Submit receipts")).toBeOnTheScreen();
    expect(screen.getByText("Independent decision")).toBeOnTheScreen();

    await fireEvent.press(
      screen.getByRole("button", { name: "Subtasks reviews" }),
    );
    expect(screen.getByText("Submit receipts")).toBeOnTheScreen();
    expect(screen.queryByText("Independent decision")).toBeNull();

    await fireEvent.press(
      screen.getByRole("button", { name: "Financial reviews" }),
    );
    expect(
      screen.getByText("No financial reviews assigned to you"),
    ).toBeOnTheScreen();
    // Chips stay available so the reviewer can switch back.
    await fireEvent.press(screen.getByRole("button", { name: "Tasks reviews" }));
    await fireEvent.press(
      screen.getByRole("button", { name: "Independent decision" }),
    );
    expect(navigate).toHaveBeenCalledWith({
      name: "task",
      id: "assigned",
      projectId: "project",
      view: "review",
    });
  } finally {
    mockTasks = [];
  }
});

test("older pages loaded under one filter never leak into another filter's list", async () => {
  jest.mocked(getAssignedIndependentReviews).mockResolvedValue([]);
  const update = (id: string, title: string, type = "assignment"): Notification => ({
    id,
    title,
    message: "",
    type: type as Notification["type"],
    read: false,
    createdAt: 1,
  });
  const shared = update("shared", "Shared boundary", "petty_cash_decision");
  const older = update("older", "Older work update");
  const cursor = { createdAt: "2026-11-09T13:30:00+00:00", id: shared.id };
  jest.mocked(fetchInboxUpdatePage).mockReset();
  jest
    .mocked(fetchInboxUpdatePage)
    .mockImplementation(async (_actor, _unread, before, _signal, filters) =>
      filters?.category === "finance"
        ? // Same boundary row as the Work view's first page.
          { items: [shared], next: cursor }
        : before
          ? { items: [older] }
          : { items: [shared], next: cursor },
    );
  await render(<ActionInbox navigate={jest.fn()} />);
  expect(await screen.findByText("Shared boundary")).toBeOnTheScreen();
  // Visit Finance first so its page is cached and returns instantly later.
  await fireEvent.press(
    screen.getByRole("button", { name: "Finance notifications, 1 unread" }),
  );
  expect(await screen.findByText("Finance updates")).toBeOnTheScreen();
  await fireEvent.press(
    screen.getByRole("button", { name: "Work notifications, 2 unread" }),
  );
  expect(await screen.findByText("Work updates")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole("button", { name: "View more" }));
  expect(await screen.findByText("Older work update")).toBeOnTheScreen();

  await fireEvent.press(
    screen.getByRole("button", { name: "Finance notifications, 1 unread" }),
  );
  expect(await screen.findByText("Finance updates")).toBeOnTheScreen();
  expect(screen.getByText("Shared boundary")).toBeOnTheScreen();
  expect(screen.queryByText("Older work update")).toBeNull();
});

test("search waits for typing to pause, filters on the server, and can be cleared", async () => {
  jest.useFakeTimers();
  try {
    jest.mocked(getAssignedIndependentReviews).mockResolvedValue([]);
    jest.mocked(fetchInboxUpdatePage).mockReset();
    jest
      .mocked(fetchInboxUpdatePage)
      .mockImplementation(async (_actor, _unread, _before, _signal, filters) =>
        filters?.search
          ? { items: [] }
          : {
              items: [
                {
                  id: "u1",
                  title: "Permit assignment",
                  message: "",
                  type: "assignment",
                  read: true,
                  createdAt: 1,
                },
              ],
            },
      );
    await render(<ActionInbox navigate={jest.fn()} />);
    expect(await screen.findByText("Permit assignment")).toBeOnTheScreen();
    const field = screen.getByLabelText("Search updates");
    await fireEvent.changeText(field, "zoning (draft)");
    // No request until typing pauses.
    expect(
      jest.mocked(fetchInboxUpdatePage).mock.calls.some((call) => !!call[4]?.search),
    ).toBe(false);
    await act(async () => jest.advanceTimersByTime(300));
    expect(await screen.findByText("No matching updates")).toBeOnTheScreen();
    expect(fetchInboxUpdatePage).toHaveBeenCalledWith(
      "actor",
      false,
      undefined,
      undefined,
      { category: "all", search: "zoning draft" },
    );
    await fireEvent.press(
      screen.getByRole("button", { name: "Clear search and filters" }),
    );
    expect(await screen.findByText("Permit assignment")).toBeOnTheScreen();
    expect(field.props.value).toBe("");
  } finally {
    jest.useRealTimers();
  }
});

test("mark all read asks first, confirms the server write, and reports failures", async () => {
  jest.mocked(getAssignedIndependentReviews).mockResolvedValue([]);
  jest.mocked(fetchInboxUpdatePage).mockReset();
  let read = false;
  jest.mocked(fetchInboxUpdatePage).mockImplementation(async () => ({
    items: [
      {
        id: "u1",
        title: "Permit assignment",
        message: "",
        type: "assignment",
        read,
        createdAt: 1,
      },
    ],
  }));
  jest
    .mocked(confirmAction)
    .mockResolvedValueOnce(false)
    .mockResolvedValue(true);
  jest
    .mocked(markAllInboxUpdatesRead)
    .mockReset()
    .mockRejectedValueOnce(new Error("Write denied"))
    .mockImplementationOnce(async () => {
      read = true;
      return 1;
    });
  await render(<ActionInbox navigate={jest.fn()} />);
  expect(await screen.findByText("Permit assignment")).toBeOnTheScreen();

  // Declining the confirmation writes nothing.
  await fireEvent.press(screen.getByRole("button", { name: "Mark all read" }));
  expect(markAllInboxUpdatesRead).not.toHaveBeenCalled();

  // A failed write is reported and the update stays unread.
  await fireEvent.press(screen.getByRole("button", { name: "Mark all read" }));
  await waitFor(() =>
    expect(
      screen.getByText("We couldn't load this information. Please try again."),
    ).toBeOnTheScreen(),
  );
  expect(screen.getByRole("button", { name: "Mark as read" })).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole("button", { name: "Mark all read" }));
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Mark as read" })).toBeNull(),
  );
  expect(markAllInboxUpdatesRead).toHaveBeenLastCalledWith("actor");
});

test("reviews renders summary hero counts, Waiting cash pill, and searchable recovery", async () => {
  jest.mocked(getAssignedIndependentReviews).mockResolvedValue([]);
  jest.mocked(fetchAssignedSubtaskReviews).mockResolvedValueOnce([
    {
      id: "prop-1",
      root_id: "root-1",
      node_id: "node-1",
      task_title: "Site Fiber Upgrade",
      subtask_title: "Configure floor 2 rack",
      kind: "completion",
      submitted_at: "2026-11-14",
      cash_blocked: true,
    },
  ]);
  await render(<ActionInbox navigate={jest.fn()} initialView="decisions" />);
  expect(await screen.findByText("WORK REVIEWS")).toBeOnTheScreen();
  expect(screen.getByText("FINANCIAL REVIEWS")).toBeOnTheScreen();
  expect(screen.getByText("Waiting cash")).toBeOnTheScreen();

  await fireEvent.changeText(
    screen.getByPlaceholderText("Search reviews"),
    "no-such-review",
  );
  expect(screen.getByText("No matching reviews")).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole("button", { name: "Clear filters" }));
  expect(screen.getByText("Configure floor 2 rack")).toBeOnTheScreen();
});

test("empty updates and reviews views render caught-up states without refresh buttons", async () => {
  jest.mocked(fetchInboxUpdatePage).mockResolvedValueOnce({ items: [] });
  jest.mocked(getAssignedIndependentReviews).mockResolvedValue([]);
  jest.mocked(fetchAssignedSubtaskReviews).mockResolvedValueOnce([]);

  await render(<ActionInbox navigate={jest.fn()} initialView="notifications" />);
  expect(await screen.findByText("You're all caught up")).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Refresh updates" })).toBeNull();

  await render(<ActionInbox navigate={jest.fn()} initialView="decisions" />);
  expect(await screen.findByText("You're all caught up")).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Refresh reviews" })).toBeNull();
});

test("Reviews merges dynamic pending workflow approvals, deduplicates existing tasks, and opens GeneralWorkflowReviewSheet for general_request", async () => {
  const pendingItems: PendingWorkflowApproval[] = [
    {
      tokenId: "tok-task-1",
      instanceId: "inst-task-1",
      blueprintId: "bp-task",
      workflowKey: "task_review_flow",
      workflowName: "Task Review Flow",
      versionId: "v1",
      versionNumber: 1,
      entityType: "task_submission",
      entityId: "task-custom-role",
      entityTitle: "Custom Role Task Audit",
      originOfficeId: "office-1",
      officeName: "Engineering Office",
      requesterId: "submitter-1",
      requesterName: "Ana Santos",
      nodeId: "n1",
      nodeLabel: "QA Engineer Check",
      targetRoleKey: "qa_engineer",
      targetRoleLabel: "QA Engineer",
      approvalPolicy: "any_one",
      approvalsRecorded: 0,
      approvalsRequired: 1,
      contextSnapshot: { project_id: "proj-42" },
      enteredAt: "2026-11-18T01:00:00Z",
      dueAt: "2026-11-25T01:00:00Z",
      canReturn: true,
      canReject: false,
    },
    {
      tokenId: "tok-gen-9",
      instanceId: "inst-gen-9",
      blueprintId: "bp-gen",
      workflowKey: "equipment_pass",
      workflowName: "Equipment Pass",
      versionId: "v2",
      versionNumber: 2,
      entityType: "general_request",
      entityId: "gen-9",
      entityTitle: "Survey Drone Gate Pass",
      originOfficeId: "office-1",
      officeName: "Engineering Office",
      requesterId: "submitter-2",
      requesterName: "Marco Reyes",
      nodeId: "n2",
      nodeLabel: "Property Custodian",
      targetRoleKey: "custodian",
      targetRoleLabel: "Property Custodian",
      approvalPolicy: "all_in_scope",
      approvalsRecorded: 1,
      approvalsRequired: 2,
      contextSnapshot: { amount: 4500 },
      enteredAt: "2026-11-18T02:00:00Z",
      dueAt: null,
      canReturn: true,
      canReject: true,
    },
  ];
  jest.mocked(getAssignedIndependentReviews).mockResolvedValue([]);
  jest.mocked(fetchAssignedSubtaskReviews).mockResolvedValueOnce([]);
  jest
    .mocked(fetchMyPendingWorkflowApprovals)
    .mockResolvedValue(pendingItems);
  jest.mocked(fetchMySubmittedWorkflowInstances).mockResolvedValue([]);

  const navigate = jest.fn();
  await render(<ActionInbox navigate={navigate} initialView="decisions" />);

  expect(await screen.findByText("Custom Role Task Audit")).toBeOnTheScreen();
  expect(screen.getByText("QA Engineer Check")).toBeOnTheScreen();
  expect(screen.getByText("Survey Drone Gate Pass")).toBeOnTheScreen();
  expect(screen.getByText("1/2 approved")).toBeOnTheScreen();

  // Tapping the custom-role task approval deep-links directly to task review
  await fireEvent.press(
    screen.getByRole("button", { name: "Custom Role Task Audit" }),
  );
  expect(navigate).toHaveBeenCalledWith({
    name: "task",
    id: "task-custom-role",
    projectId: "proj-42",
    view: "review",
  });

  // Filtering to Requests narrows cleanly to general_request items
  await fireEvent.press(
    screen.getByRole("button", { name: "Requests reviews" }),
  );
  expect(screen.queryByText("Custom Role Task Audit")).toBeNull();
  expect(screen.getByText("Survey Drone Gate Pass")).toBeOnTheScreen();

  // Tapping general_request opens GeneralWorkflowReviewSheet inline
  await fireEvent.press(
    screen.getByRole("button", { name: "Survey Drone Gate Pass" }),
  );
  expect(await screen.findByText("Approval details")).toBeOnTheScreen();
  expect(screen.getByText("Record your decision")).toBeOnTheScreen();

  jest.mocked(fetchMyPendingWorkflowApprovals).mockResolvedValue([]);
});

test("Reviews renders PendingProjectApprovalsCard and deduplicates matching project_opening workflow tokens", async () => {
  jest.mocked(getAssignedIndependentReviews).mockResolvedValue([]);
  jest.mocked(fetchAssignedSubtaskReviews).mockResolvedValueOnce([]);
  jest.mocked(listPendingProjectApprovals).mockResolvedValueOnce([
    {
      projectId: "proj-open-1",
      title: "Community Water Tank Upgrade",
      description: "Upgrade barangay reservoir filtration.",
      scope: "Tank lining and chlorinator install.",
      orgId: "office-1",
      officeName: "Engineering Office",
      startDate: "2026-12-12",
      targetDate: "2026-12-22",
      fundingNotRequired: true,
      requestedBy: "member-2",
      requestedByName: "Liza Tan",
      requestedAt: "2026-12-08T01:00:00Z",
      createdAt: "2026-12-08T01:00:00Z",
      projectLeadId: "lead-2",
      projectLeadName: "Engr. Paolo Cruz",
      taskCount: 2,
      memberCount: 3,
      tasksPreview: [],
    },
  ]);
  jest.mocked(fetchMyPendingWorkflowApprovals).mockResolvedValueOnce([
    {
      tokenId: "tok-po-dup",
      instanceId: "inst-po-dup",
      blueprintId: "bp-po",
      workflowKey: "project_opening_flow",
      workflowName: "Project Opening Approval",
      versionId: "v1",
      versionNumber: 1,
      entityType: "project_opening",
      entityId: "proj-open-1",
      entityTitle: "Community Water Tank Upgrade",
      originOfficeId: "office-1",
      officeName: "Engineering Office",
      requesterId: "member-2",
      requesterName: "Liza Tan",
      nodeId: "n1",
      nodeLabel: "Head Opening Approval",
      targetRoleKey: "head",
      targetRoleLabel: "Office Head",
      contextSnapshot: {},
      enteredAt: "2026-12-08T01:00:00Z",
      dueAt: null,
      canReturn: true,
      canReject: true,
    },
  ]);
  jest.mocked(fetchMySubmittedWorkflowInstances).mockResolvedValueOnce([]);

  await render(<ActionInbox navigate={jest.fn()} initialView="decisions" />);

  expect(
    await screen.findByText("Pending project approvals"),
  ).toBeOnTheScreen();
  // Deduplicated: title appears once inside PendingProjectApprovalsCard, not duplicated in ReviewsQueueCard
  expect(screen.getAllByText("Community Water Tank Upgrade")).toHaveLength(1);
  expect(
    screen.getByRole("button", {
      name: "Approve project Community Water Tank Upgrade",
    }),
  ).toBeOnTheScreen();
  expect(screen.queryByText("You're all caught up")).toBeNull();
});

test("Reviews renders ProjectFundingCertificationsCard and deduplicates matching project_funding workflow tokens", async () => {
  jest.mocked(getAssignedIndependentReviews).mockResolvedValue([]);
  jest.mocked(fetchAssignedSubtaskReviews).mockResolvedValueOnce([]);
  jest.mocked(listPendingProjectApprovals).mockResolvedValueOnce([]);
  jest.mocked(fetchPendingProjectFundingCertifications).mockResolvedValueOnce([
    {
      id: "fr-cert-1",
      projectId: "proj-fund-1",
      projectTitle: "Health Center Cold Chain Expansion",
      projectScope: "Install solar vaccine refrigerators.",
      projectStatus: "planning",
      publicationState: "draft",
      orgId: "office-1",
      requestedBy: "head-1",
      requestedByName: "Head Santos",
      headApprovedBy: "head-1",
      headApprovedByName: "Head Santos",
      headApprovedAt: "2026-12-08T01:00:00Z",
      reason: "Urgent vaccine cold-storage compliance.",
      status: "pending_accounting",
      createdAt: "2026-12-08T01:00:00Z",
      totalAmount: 120000,
      lines: [
        {
          partitionId: "part-1",
          sourceName: "Medical Equipment",
          fiscalYear: 2026,
          amount: 120000,
          available: 200000,
        },
      ],
      canEndorse: false,
      canCertify: true,
    },
  ]);
  jest.mocked(fetchMyPendingWorkflowApprovals).mockResolvedValueOnce([
    {
      tokenId: "tok-pf-dup",
      instanceId: "inst-pf-dup",
      blueprintId: "bp-pf",
      workflowKey: "project_funding_flow",
      workflowName: "Project Funding Approval",
      versionId: "v1",
      versionNumber: 1,
      entityType: "project_funding",
      entityId: "fr-cert-1",
      entityTitle: "Health Center Cold Chain Expansion",
      originOfficeId: "office-1",
      officeName: "Health Office",
      requesterId: "head-1",
      requesterName: "Head Santos",
      nodeId: "n2",
      nodeLabel: "Accounting Certification",
      targetRoleKey: "accounting_staff",
      targetRoleLabel: "Accounting Staff",
      contextSnapshot: { project_id: "proj-fund-1", amount: 120000 },
      enteredAt: "2026-12-08T01:00:00Z",
      dueAt: null,
      canReturn: true,
      canReject: true,
    },
  ]);
  jest.mocked(fetchMySubmittedWorkflowInstances).mockResolvedValueOnce([]);

  await render(<ActionInbox navigate={jest.fn()} initialView="decisions" />);

  expect(
    await screen.findByText("Project funding approvals"),
  ).toBeOnTheScreen();
  expect(
    screen.getAllByText("Health Center Cold Chain Expansion"),
  ).toHaveLength(1);
  expect(
    screen.getByRole("button", {
      name: "Certify & reserve funds for Health Center Cold Chain Expansion",
    }),
  ).toBeOnTheScreen();
  expect(screen.queryByText("You're all caught up")).toBeNull();
});

test("Head Reviews renders PendingProjectCompletionReviewsCard and deduplicates matching project_closeout workflow tokens", async () => {
  mockProfile = { id: "actor", role: "head", org_id: "office-1" };
  try {
    jest.mocked(getAssignedIndependentReviews).mockResolvedValue([]);
    jest.mocked(fetchAssignedSubtaskReviews).mockResolvedValueOnce([]);
    jest.mocked(fetchInboxUpdatePage).mockResolvedValueOnce({ items: [] });
    jest.mocked(listPendingProjectApprovals).mockResolvedValueOnce([]);
    jest.mocked(fetchPendingProjectFundingCertifications).mockResolvedValueOnce([]);
    jest.mocked(listPendingProjectCompletionReviews).mockResolvedValueOnce([
      {
        projectId: "proj-close-dup",
        projectTitle: "Public Library Roof Repair",
        orgId: "office-1",
        projectLeadId: "lead-4",
        projectLeadName: "Engr. Ramos",
        requestedBy: "lead-4",
        requestedByName: "Engr. Ramos",
        requestedAt: "2026-12-08T02:00:00Z",
        note: "Waterproofing and gutter inspection signed off.",
        startDate: "2026-11-01",
        targetDate: "2026-12-10",
      },
    ]);
    jest.mocked(fetchMyPendingWorkflowApprovals).mockResolvedValueOnce([
      {
        tokenId: "tok-pc-dup",
        instanceId: "inst-pc-dup",
        blueprintId: "bp-pc",
        workflowKey: "project_closeout_seal",
        workflowName: "Project Closeout & Seal",
        versionId: "v1",
        versionNumber: 1,
        entityType: "project_closeout",
        entityId: "proj-close-dup",
        entityTitle: "Public Library Roof Repair",
        originOfficeId: "office-1",
        officeName: "Engineering Office",
        requesterId: "lead-4",
        requesterName: "Engr. Ramos",
        nodeId: "n2",
        nodeLabel: "Head Final Completion",
        targetRoleKey: "head",
        targetRoleLabel: "Office Head",
        contextSnapshot: {},
        enteredAt: "2026-12-08T02:00:00Z",
        dueAt: null,
        canReturn: true,
        canReject: false,
      },
    ]);
    jest.mocked(fetchMySubmittedWorkflowInstances).mockResolvedValueOnce([]);

    await render(<ActionInbox navigate={jest.fn()} initialView="decisions" />);

    expect(
      await screen.findByText("Project completion reviews"),
    ).toBeOnTheScreen();
    // Deduplicated: title appears once inside PendingProjectCompletionReviewsCard
    expect(screen.getAllByText("Public Library Roof Repair")).toHaveLength(1);
    expect(
      screen.getByRole("button", {
        name: "Review and complete Public Library Roof Repair",
      }),
    ).toBeOnTheScreen();
    expect(screen.queryByText("You're all caught up")).toBeNull();
  } finally {
    mockProfile = { id: "actor", role: "member" };
  }
});
