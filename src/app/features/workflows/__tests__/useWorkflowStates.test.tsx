import { beforeEach, expect, jest, test } from "@jest/globals";
import { act, render, screen, waitFor } from "@testing-library/react-native";
import { Text } from "../../../components/ui/Typography";
import { nativeWindow } from "../../../../platform/webRuntime";
import { supabase } from "../../../../platform/supabase";
import {
  WORKFLOWS_CHANGED_EVENT,
  fetchActiveEntityStates,
  fetchEntityApprovalJourney,
} from "../../../../core/web/app/features/workflows/services/workflowService";
import type {
  WorkflowActiveEntityState,
  WorkflowApprovalJourney,
} from "../../../../core/web/app/features/workflows/types";
import {
  useEntityApprovalJourney,
  useWorkflowStates,
} from "../useWorkflowStates";

const postgresHandlers: Array<() => void> = [];

jest.mock(
  "../../../../core/web/app/features/workflows/services/workflowService",
  () => ({
    WORKFLOWS_CHANGED_EVENT: "eflow:workflows-changed",
    fetchActiveEntityStates: jest.fn(),
    fetchEntityApprovalJourney: jest.fn(),
  }),
);

jest.mock("../../../../platform/supabase", () => {
  const channel: any = {
    on: jest.fn((_event: string, _filter: unknown, cb: () => void) => {
      postgresHandlers.push(cb);
      return channel;
    }),
    subscribe: jest.fn((cb?: (status: string) => void) => {
      cb?.("SUBSCRIBED");
      return channel;
    }),
  };
  return {
    supabase: {
      channel: jest.fn(() => channel),
      removeChannel: jest.fn(async () => "ok"),
    },
  };
});

function StatesHarness({
  ids,
  enabled = true,
}: {
  ids: string[];
  enabled?: boolean;
}) {
  const { states, loading } = useWorkflowStates("task_submission", ids, enabled);
  return (
    <Text testID="wf-state">
      {loading
        ? "loading"
        : Object.entries(states)
            .map(([id, st]) => `${id}:${st.nodeLabel}`)
            .join("|")}
    </Text>
  );
}

function JourneyHarness({
  initialJourney,
}: {
  initialJourney: WorkflowApprovalJourney | null;
}) {
  const { journey } = useEntityApprovalJourney(
    "task_submission",
    "task-1",
    true,
    initialJourney,
  );
  return <Text testID="wf-journey">{journey ? journey.status : "none"}</Text>;
}

beforeEach(() => {
  jest.clearAllMocks();
  postgresHandlers.length = 0;
});

test("useWorkflowStates deduplicates/sorts entity IDs and refreshes on WORKFLOWS_CHANGED_EVENT and Realtime", async () => {
  const state1: WorkflowActiveEntityState = {
    instanceId: "inst-1",
    workflowKey: "task_review_flow",
    workflowName: "Task Review Flow",
    instanceStatus: "in_progress",
    tokenId: "tok-1",
    nodeId: "node-1",
    nodeLabel: "Stage 1 Review",
    targetRoleKey: "project_lead",
    targetRoleLabel: "Project Lead",
    approvalPolicy: "any_one",
    approvalsRecorded: 0,
    approvalsRequired: 1,
    dueAt: null,
    canAct: true,
    canReturn: true,
    canReject: false,
    currentStepIndex: 1,
    totalSteps: 2,
    completedSteps: 0,
  };
  const state2: WorkflowActiveEntityState = {
    ...state1,
    nodeId: "node-2",
    nodeLabel: "Stage 2 Head",
    currentStepIndex: 2,
    completedSteps: 1,
  };

  jest
    .mocked(fetchActiveEntityStates)
    .mockResolvedValueOnce({ "a-task": state1 })
    .mockResolvedValueOnce({ "a-task": state2 });

  const view = await render(
    <StatesHarness ids={["b-task", "a-task", "a-task", ""]} />,
  );

  await waitFor(() =>
    expect(screen.getByTestId("wf-state")).toHaveTextContent(
      "a-task:Stage 1 Review",
    ),
  );
  expect(fetchActiveEntityStates).toHaveBeenCalledWith("task_submission", [
    "a-task",
    "b-task",
  ]);
  expect(postgresHandlers.length).toBe(2); // workflow_instances + workflow_active_tokens

  await act(async () => {
    nativeWindow.dispatchEvent({ type: WORKFLOWS_CHANGED_EVENT });
    await new Promise((resolve) => setTimeout(resolve, 260));
  });

  await waitFor(() =>
    expect(screen.getByTestId("wf-state")).toHaveTextContent(
      "a-task:Stage 2 Head",
    ),
  );

  await view.unmount();
  expect(supabase.removeChannel).toHaveBeenCalledTimes(1);
});

test("useEntityApprovalJourney displays initialJourney immediately and updates when server resolves", async () => {
  let resolveJourney!: (value: WorkflowApprovalJourney | null) => void;
  jest.mocked(fetchEntityApprovalJourney).mockReturnValue(
    new Promise((resolve) => {
      resolveJourney = resolve;
    }),
  );

  const initial: WorkflowApprovalJourney = {
    instanceId: "inst-1",
    workflowKey: "task_review_flow",
    workflowName: "Task Review Flow",
    versionNumber: 1,
    entityType: "task_submission",
    entityId: "task-1",
    entityTitle: "Task 1",
    status: "in_progress",
    requesterId: "u-1",
    requesterName: "Ana",
    startedAt: "2026-11-18T01:00:00Z",
    completedAt: null,
    startLabel: "Submitted",
    terminalLabel: "Approved",
    currentStepIndex: 1,
    totalSteps: 1,
    completedSteps: 0,
    stages: [],
    logs: [],
  };

  await render(<JourneyHarness initialJourney={initial} />);
  expect(screen.getByTestId("wf-journey")).toHaveTextContent("in_progress");

  await act(async () => {
    resolveJourney({ ...initial, status: "completed" });
  });

  await waitFor(() =>
    expect(screen.getByTestId("wf-journey")).toHaveTextContent("completed"),
  );
});
