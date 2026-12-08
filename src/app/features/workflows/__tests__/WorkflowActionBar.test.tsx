import { beforeEach, expect, jest, test } from "@jest/globals";
import * as ReactNative from "react-native";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ToastProvider } from "../../../components/ui/Toast";
import { nativeWindow } from "../../../../platform/webRuntime";
import { confirmAction } from "../../../shared/confirm";
import {
  advanceWorkflowToken,
  resubmitWorkflowInstance,
} from "../../../../core/web/app/features/workflows/services/workflowService";
import { WorkflowActionBar } from "../WorkflowActionBar";

jest.mock(
  "../../../../core/web/app/features/workflows/services/workflowService",
  () => ({
    WORKFLOWS_CHANGED_EVENT: "eflow:workflows-changed",
    advanceWorkflowToken: jest.fn(),
    resubmitWorkflowInstance: jest.fn(),
  }),
);

jest.mock("../../../shared/confirm", () => ({
  confirmAction: jest.fn(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(confirmAction).mockResolvedValue(true);
});

test("enforces Separation of Duties and Admin read-only visibility guards", async () => {
  const adminView = await render(
    <WorkflowActionBar
      tokenId="tok-1"
      instanceId="inst-1"
      mode="decide"
      isAdmin
    />,
  );
  expect(adminView.toJSON()).toBeNull();
  await adminView.unmount();

  const requesterDecideView = await render(
    <WorkflowActionBar
      tokenId="tok-1"
      instanceId="inst-1"
      mode="decide"
      isRequester
    />,
  );
  expect(requesterDecideView.toJSON()).toBeNull();
  await requesterDecideView.unmount();

  const noTokenView = await render(
    <WorkflowActionBar tokenId={null} instanceId="inst-1" mode="decide" />,
  );
  expect(noTokenView.toJSON()).toBeNull();
  await noTokenView.unmount();

  const nonRequesterResubmitView = await render(
    <WorkflowActionBar
      instanceId="inst-1"
      mode="resubmit"
      isRequester={false}
    />,
  );
  expect(nonRequesterResubmitView.toJSON()).toBeNull();
});

test("approves multi-stage token after confirmation, broadcasts refresh events, and shows handoff toast", async () => {
  jest.mocked(advanceWorkflowToken).mockResolvedValue({
    instanceId: "inst-1",
    status: "in_progress",
  });
  const onCompleted = jest.fn(async () => {});
  const seenEvents: string[] = [];
  const listener = (event: { type: string }) => seenEvents.push(event.type);
  nativeWindow.addEventListener("eflow:work-updated", listener);
  nativeWindow.addEventListener("eflow:finance-updated", listener);

  try {
    await render(
      <ToastProvider>
        <WorkflowActionBar
          tokenId="tok-stage-1"
          instanceId="inst-1"
          mode="decide"
          canReturn
          canReject
          onCompleted={onCompleted}
        />
      </ToastProvider>,
    );

    await fireEvent.press(screen.getByRole("button", { name: "Approve" }));

    await waitFor(() =>
      expect(advanceWorkflowToken).toHaveBeenCalledWith(
        "tok-stage-1",
        "approve",
        "",
      ),
    );
    expect(confirmAction).toHaveBeenCalledWith(
      "Approve this stage?",
      expect.any(String),
      "Approve",
      false,
    );
    expect(
      await screen.findByText("Stage approved — forwarded to next approver."),
    ).toBeOnTheScreen();
    expect(seenEvents).toEqual(
      expect.arrayContaining(["eflow:work-updated", "eflow:finance-updated"]),
    );
    expect(onCompleted).toHaveBeenCalledTimes(1);
  } finally {
    nativeWindow.removeEventListener("eflow:work-updated", listener);
    nativeWindow.removeEventListener("eflow:finance-updated", listener);
  }
});

test("cancelling confirmation does not advance workflow token", async () => {
  jest.mocked(confirmAction).mockResolvedValue(false);
  await render(
    <ToastProvider>
      <WorkflowActionBar tokenId="tok-1" instanceId="inst-1" mode="decide" />
    </ToastProvider>,
  );

  await fireEvent.press(screen.getByRole("button", { name: "Approve" }));

  expect(confirmAction).toHaveBeenCalledTimes(1);
  expect(advanceWorkflowToken).not.toHaveBeenCalled();
});

test("enforces required remarks before sending back or rejecting and passes trimmed remarks when provided", async () => {
  jest.mocked(advanceWorkflowToken).mockResolvedValue({
    instanceId: "inst-1",
    status: "returned",
  });

  await render(
    <ToastProvider>
      <WorkflowActionBar
        tokenId="tok-1"
        instanceId="inst-1"
        mode="decide"
        canReturn
        canReject
      />
    </ToastProvider>,
  );

  await fireEvent.press(screen.getByRole("button", { name: "Send back" }));
  expect(
    await screen.findByText(
      "Add a short note before sending back or rejecting.",
    ),
  ).toBeOnTheScreen();
  expect(advanceWorkflowToken).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByRole("button", { name: "Reject" }));
  expect(advanceWorkflowToken).not.toHaveBeenCalled();

  await fireEvent.changeText(
    screen.getByLabelText("Review note"),
    "  Please attach official OR.  ",
  );
  await fireEvent.press(screen.getByRole("button", { name: "Send back" }));

  await waitFor(() =>
    expect(advanceWorkflowToken).toHaveBeenCalledWith(
      "tok-1",
      "return",
      "Please attach official OR.",
    ),
  );
  expect(
    await screen.findByText("Sent back for changes."),
  ).toBeOnTheScreen();
});

test("supports requester resubmit mode and stacks cleanly at 200% font scale", async () => {
  const dimsSpy = jest
    .spyOn(ReactNative, "useWindowDimensions")
    .mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 2 });
  jest.mocked(resubmitWorkflowInstance).mockResolvedValue(undefined);
  const onCompleted = jest.fn(async () => {});

  try {
    await render(
      <ToastProvider>
        <WorkflowActionBar
          instanceId="inst-9"
          mode="resubmit"
          isRequester
          onCompleted={onCompleted}
        />
      </ToastProvider>,
    );

    await fireEvent.changeText(
      screen.getByLabelText("Resubmission note"),
      "Attached updated quotation.",
    );
    await fireEvent.press(
      screen.getByRole("button", { name: "Resubmit request" }),
    );

    await waitFor(() =>
      expect(resubmitWorkflowInstance).toHaveBeenCalledWith(
        "inst-9",
        "Attached updated quotation.",
      ),
    );
    expect(await screen.findByText("Request resubmitted.")).toBeOnTheScreen();
    expect(onCompleted).toHaveBeenCalledTimes(1);
  } finally {
    dimsSpy.mockRestore();
  }
});
