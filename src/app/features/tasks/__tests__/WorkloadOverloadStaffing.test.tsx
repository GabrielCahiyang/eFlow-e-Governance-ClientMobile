import { beforeEach, expect, jest, test } from "@jest/globals";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { rememberWorkCapabilityContext } from "../../../../core/web/app/features/nested-work/selectors/capabilities";
import {
  fetchWorkTree,
  saveWorkTree,
} from "../../../../core/web/app/features/nested-work/services/workTreeService";
import type { WorkTreeSnapshot } from "../../../../core/web/app/features/nested-work/types";
import {
  DEFAULT_WORKLOAD_THRESHOLDS,
  type MemberWorkloadSummary,
} from "../../../../core/web/app/features/workload/types";
import { draftStore } from "../../../../platform/draftStore";
import { clearAllFormDrafts } from "../../../shared/formDraftMemory";
import { ToastProvider } from "../../../components/ui/Toast";
import {
  PostCreateStaffingSheet,
  resolvePostCreateTaskStaffing,
} from "../PostCreateStaffingSheet";

const mockFetchSummary = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const mockFetchDetail = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const mockRecordOverride = jest.fn(async (_input: unknown) => undefined);
const mockInvalidateCache = jest.fn();

jest.mock("../../authentication", () => ({
  useAuth: () => ({ profile: { id: "head-1", role: "head" } }),
}));
jest.mock("../../../../platform/supabase", () => ({ supabase: {} }));
jest.mock("../../../../platform/draftStore", () => ({
  draftStore: { get: jest.fn(), remove: jest.fn(), set: jest.fn() },
}));
jest.mock(
  "../../../../core/web/app/features/nested-work/services/workTreeService",
  () => ({
    fetchWorkTree: jest.fn(),
    saveWorkTree: jest.fn(),
  }),
);
jest.mock(
  "../../../../core/web/app/features/workload/services/workloadService",
  () => ({
    fetchOfficeWorkloadSummary: (...args: unknown[]) =>
      mockFetchSummary(...args),
    fetchMemberWorkloadDetail: (...args: unknown[]) => mockFetchDetail(...args),
    recordWorkloadOverloadOverride: (input: unknown) =>
      mockRecordOverride(input),
    invalidateWorkloadCache: () => mockInvalidateCache(),
  }),
);

const elenaOverloaded: MemberWorkloadSummary = {
  userId: "worker-1",
  fullName: "Elena Cruz",
  email: "elena@lgu.gov.ph",
  role: "member",
  isOfficeHead: false,
  activeProjectsLed: 1,
  planningProjectsLed: 0,
  projectMemberships: 2,
  taskLeads: 2,
  taskContributions: 3,
  subtaskLeads: 1,
  subtaskContributions: 2,
  pendingReviews: 1,
  overdueCount: 0,
  dueSoonCount: 2,
  loadPoints: 100,
  utilizationPercent: 100,
  tier: "overloaded",
  reasons: ["Workload reached 100% capacity"],
};

const marcoBalanced: MemberWorkloadSummary = {
  userId: "worker-2",
  fullName: "Marco Diaz",
  email: "marco@lgu.gov.ph",
  role: "member",
  isOfficeHead: false,
  activeProjectsLed: 0,
  planningProjectsLed: 0,
  projectMemberships: 1,
  taskLeads: 0,
  taskContributions: 2,
  subtaskLeads: 0,
  subtaskContributions: 1,
  pendingReviews: 0,
  overdueCount: 0,
  dueSoonCount: 0,
  loadPoints: 30,
  utilizationPercent: 30,
  tier: "balanced",
  reasons: [],
};

function buildTaskSnapshot(): WorkTreeSnapshot {
  const snapshot = {
    revision: 2,
    root: {
      status: "in_progress",
      id: "task-1",
      kind: "office",
      office: "office-1",
      project: "project-1",
      lead: null,
      open: true,
      people: [],
      capabilities: {
        appoint_lead: { allowed: true, reason_code: null },
        manage_contributors: { allowed: true, reason_code: null },
        create_child: { allowed: true, reason_code: null },
      },
    },
    nodes: [],
    people: [
      { id: "worker-1", name: "Elena Cruz", eligible: true },
      { id: "worker-2", name: "Marco Diaz", eligible: true },
    ],
  } as unknown as WorkTreeSnapshot;
  rememberWorkCapabilityContext(snapshot, "head-1");
  return snapshot;
}

beforeEach(() => {
  clearAllFormDrafts();
  jest.clearAllMocks();
  jest.mocked(draftStore.get).mockResolvedValue(null);
  mockFetchSummary.mockResolvedValue({
    orgId: "office-1",
    thresholds: DEFAULT_WORKLOAD_THRESHOLDS,
    members: [elenaOverloaded, marcoBalanced],
    calculatedAt: "2026-12-08T03:00:00Z",
  });
  mockFetchDetail.mockResolvedValue({
    member: {
      userId: "worker-1",
      fullName: "Elena Cruz",
      email: "elena@lgu.gov.ph",
      role: "member",
      orgId: "office-1",
      orgName: "Engineering Office",
      isOfficeHead: false,
    },
    summary: elenaOverloaded,
    thresholds: DEFAULT_WORKLOAD_THRESHOLDS,
    items: [],
    hiddenCounts: { projects: 0, tasks: 0, subtasks: 0, reviews: 0 },
    alternatives: [marcoBalanced],
    calculatedAt: "2026-12-08T03:00:00Z",
  });
});

test("PostCreateStaffingSheet shows candidate capacity badges, blocks unconfirmed overload, and logs audited override on save", async () => {
  const snapshot = buildTaskSnapshot();
  jest.mocked(fetchWorkTree).mockResolvedValue(snapshot);
  jest.mocked(saveWorkTree).mockResolvedValue({ ...snapshot, revision: 3 });

  const target = await resolvePostCreateTaskStaffing({
    taskId: "task-1",
    title: "Bridge survey",
    actorId: "head-1",
  });
  expect(target?.kind).toBe("task");

  const onClose = jest.fn();
  const onSaved = jest.fn(async () => {});
  await render(
    <ToastProvider>
      <PostCreateStaffingSheet
        target={target!}
        projectStatus="active"
        onClose={onClose}
        onSaved={onSaved}
      />
    </ToastProvider>,
  );

  await fireEvent.press(screen.getByRole("button", { name: "Choose people" }));
  await fireEvent.press(screen.getByRole("button", { name: "Appointed Lead" }));

  expect(await screen.findByText("Overloaded · 100% capacity")).toBeOnTheScreen();
  expect(screen.getByText("Balanced · 30% capacity")).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole("radio", { name: "Elena Cruz" }));
  await fireEvent.press(screen.getByRole("button", { name: "Confirm Lead" }));

  expect(
    await screen.findByText(/100% → 105% capacity \(\+5% as Task Lead\)/),
  ).toBeOnTheScreen();

  // Attempt save without confirming override -> blocked before saveWorkTree
  await fireEvent.press(screen.getByRole("button", { name: "Save team" }));
  expect(
    await screen.findByText(
      /Confirm you reviewed this member’s workload or switch to a lighter-loaded teammate/,
    ),
  ).toBeOnTheScreen();
  expect(saveWorkTree).not.toHaveBeenCalled();

  // Acknowledge + provide >= 10 char justification -> saves and logs audited override
  await fireEvent(
    screen.getByLabelText("Confirm workload override for Elena Cruz"),
    "valueChange",
    true,
  );
  await fireEvent.changeText(
    screen.getByLabelText("Reason for workload override (Elena Cruz)"),
    "Elena owns the site survey instruments required for this task.",
  );
  await fireEvent.press(screen.getByRole("button", { name: "Save team" }));

  await waitFor(() => expect(saveWorkTree).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(mockRecordOverride).toHaveBeenCalledTimes(1));
  expect(mockRecordOverride).toHaveBeenCalledWith(
    expect.objectContaining({
      targetUserId: "worker-1",
      contextType: "task",
      entityId: "task-1",
      proposedRole: "task_lead",
      reason: "Elena owns the site survey instruments required for this task.",
      snapshot: expect.objectContaining({
        projectedTier: "overloaded",
      }),
    }),
  );
  expect(mockInvalidateCache).toHaveBeenCalled();
});

test("Office Head can 1-tap switch from an overloaded candidate to a lighter-loaded teammate without logging an override", async () => {
  const snapshot = buildTaskSnapshot();
  jest.mocked(fetchWorkTree).mockResolvedValue(snapshot);
  jest.mocked(saveWorkTree).mockResolvedValue({ ...snapshot, revision: 3 });

  const target = await resolvePostCreateTaskStaffing({
    taskId: "task-1",
    title: "Drainage audit",
    actorId: "head-1",
  });

  await render(
    <ToastProvider>
      <PostCreateStaffingSheet
        target={target!}
        projectStatus="active"
        onClose={jest.fn()}
        onSaved={jest.fn(async () => {})}
      />
    </ToastProvider>,
  );

  await fireEvent.press(screen.getByRole("button", { name: "Choose people" }));
  await fireEvent.press(screen.getByRole("button", { name: "Appointed Lead" }));
  await fireEvent.press(await screen.findByRole("radio", { name: "Elena Cruz" }));
  await fireEvent.press(screen.getByRole("button", { name: "Confirm Lead" }));

  expect(await screen.findByText("Lighter-loaded teammates")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole("button", { name: "Switch" }));

  await waitFor(() =>
    expect(screen.queryByText("Lighter-loaded teammates")).toBeNull(),
  );

  await fireEvent.press(screen.getByRole("button", { name: "Save team" }));
  await waitFor(() =>
    expect(saveWorkTree).toHaveBeenCalledWith(
      "task-1",
      expect.objectContaining({
        payload: expect.objectContaining({ lead: "worker-2" }),
      }),
    ),
  );
  expect(mockRecordOverride).not.toHaveBeenCalled();
});
