import { afterEach, beforeEach, describe, expect, jest, test } from "@jest/globals";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Linking, Platform, StyleSheet } from "react-native";
import { ToastProvider } from "../../../components/ui/Toast";
import { OfficePettyCash } from "../OfficePettyCash";

let mockProfile = {
  id: "staff-1",
  role: "accounting_staff",
  org_id: "office-a",
  is_active: true,
};
let mockOrg: Record<string, unknown> = {
  id: "office-a",
  name: "Finance Office",
  head_user_id: "head-1",
};

const mockRpc = jest.fn<(...args: unknown[]) => Promise<{ data: unknown; error: unknown }>>();
const mockConfirmAction = jest.fn(async () => true);
const signedUrl = "https://example.test/signed-receipt.pdf";
const mockSignedUrl =
  jest.fn<
    (...args: unknown[]) => Promise<{
      data: { signedUrl: string } | null;
      error: Error | null;
    }>
  >();

jest.mock("../../../shared/confirm", () => ({
  confirmAction: (...args: unknown[]) => mockConfirmAction(...(args as [])),
}));

jest.mock("../../authentication", () => ({
  useAuth: () => ({
    profile: mockProfile,
    organization: mockOrg,
  }),
}));

jest.mock("../../../../platform/supabase", () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    storage: {
      from: () => ({
        createSignedUrl: (...args: unknown[]) => mockSignedUrl(...args),
      }),
    },
  },
}));

jest.mock("../../../../platform/draftStore", () => ({
  draftStore: {
    get: async () => undefined,
    set: async () => undefined,
    remove: async () => undefined,
  },
}));

const sampleSnapshot = {
  available: 18250,
  reserved: 6750,
  outstanding: 5000,
  replenishable: 5000,
  requests: [
    {
      id: "req-1",
      requester: "member-1",
      requesterName: "Juan Dela Cruz",
      purpose: "Field Supplies for Barangay Outreach",
      amount: 3500,
      spent: 0,
      status: "approved",
      receipts: [],
    },
    {
      id: "req-2",
      requester: "member-2",
      requesterName: "Maria Santos",
      purpose: "Printing & ID Lanyards",
      amount: 3250,
      spent: 3100,
      status: "receipt_approved",
      canSettle: true,
      receipts: [
        {
          vendor: "Copy Center",
          number: "OR-001",
          date: "2026-11-15",
          path: "req-2/r1.pdf",
        },
        {
          vendor: "Lanyard Co",
          number: "OR-002",
          date: "2026-11-15",
          path: "req-2/r2.pdf",
        },
      ],
    },
    {
      id: "req-3",
      requester: "staff-1",
      requesterName: "Accounting Staff",
      purpose: "Notarial & Postage Stamps",
      amount: 1750,
      spent: 0,
      status: "released",
      receipts: [],
    },
    {
      id: "req-4",
      requester: "staff-1",
      requesterName: "Accounting Staff",
      purpose: "Office Toner Cartridges",
      amount: 3800,
      spent: 3800,
      status: "receipt_approved",
      canSettle: false,
      settlementBlocked: true,
      headNotified: true,
      receipts: [
        {
          vendor: "Ink Hub",
          number: "OR-099",
          date: "2026-11-16",
          path: "req-4/r1.pdf",
        },
      ],
    },
  ],
};

beforeEach(() => {
  mockProfile = {
    id: "staff-1",
    role: "accounting_staff",
    org_id: "office-a",
    is_active: true,
  };
  mockOrg = {
    id: "office-a",
    name: "Finance Office",
    head_user_id: "head-1",
  };
  mockRpc.mockReset();
  mockConfirmAction.mockClear();
  mockConfirmAction.mockResolvedValue(true);
  mockSignedUrl.mockReset();
  mockSignedUrl.mockResolvedValue({ data: { signedUrl }, error: null });
  mockRpc.mockImplementation(async (fn: unknown) => {
    if (fn === "wf_active_entity_states") return { data: {}, error: null };
    if (fn === "wf_get_entity_approval_journey") return { data: null, error: null };
    return { data: sampleSnapshot, error: null };
  });
});

test("compact fast-action petty cash renders Hero pods, clean status pills, filters, receipt chips, and role-gated actions", async () => {
  const openSpy = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined as never);
  try {
    await render(<OfficePettyCash office="office-a" />);

    expect(await screen.findByText("Office revolving fund")).toBeOnTheScreen();
    expect(screen.getByText("₱18,250.00")).toBeOnTheScreen();
    expect(screen.getByText("₱6,750.00")).toBeOnTheScreen();
    expect(screen.getByText("Outstanding ₱5,000.00")).toBeOnTheScreen();
    expect(screen.getByText("Can replenish ₱5,000.00")).toBeOnTheScreen();

    expect(screen.getByRole("button", { name: "Request cash" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Replenish" })).toBeOnTheScreen();
    expect(screen.getByText("Fund requests")).toBeOnTheScreen();
    expect(screen.getByText("4 items")).toBeOnTheScreen();

    // Clean pill Status without crescent borderLeftWidth
    const statusPill = screen.getByLabelText("Status: Authorized");
    const pillStyle = StyleSheet.flatten(statusPill.props.style);
    expect(pillStyle.borderRadius).toBe(999);
    expect(pillStyle.borderLeftWidth).toBeUndefined();

    // Role & self-settlement constraints enforced cleanly
    expect(
      screen.getByRole("button", {
        name: "Record cash release for Field Supplies for Barangay Outreach",
      }),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole("button", {
        name: "Settle petty cash for Printing & ID Lanyards",
      }),
    ).toBeOnTheScreen();
    expect(
      screen.queryByRole("button", {
        name: "Settle petty cash for Office Toner Cartridges",
      }),
    ).toBeNull();
    expect(
      screen.getByText(/Staff cannot settle their own petty cash/i),
    ).toBeOnTheScreen();

    // Filter chips narrow requests quickly
    await fireEvent.press(screen.getByRole("button", { name: "Action needed (3)" }));
    expect(screen.getByText("3 items")).toBeOnTheScreen();
    expect(screen.queryByText("Office Toner Cartridges")).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: "All (4)" }));
    expect(screen.getByText("4 items")).toBeOnTheScreen();

    // Compact receipt chip triggers signed URL read
    await fireEvent.press(
      screen.getByRole("button", { name: "View receipt 1 for Printing & ID Lanyards" }),
    );
    expect(mockSignedUrl).toHaveBeenCalledWith("req-2/r1.pdf", 60);
    expect(openSpy).toHaveBeenCalledWith(signedUrl);
  } finally {
    openSpy.mockRestore();
  }
});

describe("receipt links in the browser", () => {
  const replace = jest.fn();
  const close = jest.fn();
  const open = jest.fn<Window["open"]>();
  const pressReceipt = async () => {
    await render(<OfficePettyCash office="office-a" />);
    await fireEvent.press(
      await screen.findByRole("button", {
        name: "View receipt 2 for Printing & ID Lanyards",
      }),
    );
  };

  beforeEach(() => {
    jest.replaceProperty(Platform, "OS", "web");
    Object.defineProperty(window, "open", {
      configurable: true,
      writable: true,
      value: open,
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(window, "open");
    jest.restoreAllMocks();
  });

  test("reserves a tab before requesting the selected private file URL", async () => {
    const tab = { opener: window, closed: false, close, location: { replace } };
    open.mockReturnValue(tab as unknown as Window);
    let resolveSignedUrl!: (result: Awaited<ReturnType<typeof mockSignedUrl>>) => void;
    mockSignedUrl.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          expect(open).toHaveBeenCalledWith("about:blank", "_blank");
          expect(tab.opener).toBeNull();
          resolveSignedUrl = resolve;
        }),
    );

    await pressReceipt();
    expect(mockSignedUrl).toHaveBeenCalledWith("req-2/r2.pdf", 60);
    expect(replace).not.toHaveBeenCalled();
    await act(async () => resolveSignedUrl({ data: { signedUrl }, error: null }));
    expect(replace).toHaveBeenCalledWith(signedUrl);
    expect(close).not.toHaveBeenCalled();
  });

  test("explains what to do when the browser blocks the tab", async () => {
    open.mockReturnValue(null);
    await pressReceipt();
    expect(await screen.findByText(/Allow pop-ups for eFlow/)).toBeOnTheScreen();
    expect(mockSignedUrl).not.toHaveBeenCalled();
  });

  test("closes the reserved tab if the signed URL is unavailable", async () => {
    open.mockReturnValue({ close, location: { replace } } as unknown as Window);
    mockSignedUrl.mockResolvedValueOnce({ data: null, error: null });
    await pressReceipt();
    expect(await screen.findByText("This receipt is unavailable.")).toBeOnTheScreen();
    expect(close).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });
});

test("Member sees neither Replenish nor Accounting-only settlement controls", async () => {
  mockProfile = {
    id: "member-1",
    role: "member",
    org_id: "office-a",
    is_active: true,
  };
  await render(<OfficePettyCash office="office-a" />);

  expect(await screen.findByText("Field Supplies for Barangay Outreach")).toBeOnTheScreen();
  expect(screen.queryByText(/Can replenish/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Replenish" })).toBeNull();
  expect(
    screen.queryByRole("button", {
      name: "Record cash release for Field Supplies for Barangay Outreach",
    }),
  ).toBeNull();
  expect(
    screen.getByRole("button", {
      name: "Cancel request for Field Supplies for Barangay Outreach",
    }),
  ).toBeOnTheScreen();
});

test("displays live office_policy limits in hero copy instead of hardcoded defaults", async () => {
  mockRpc.mockImplementation(async (fn: unknown) => {
    if (fn === "wf_active_entity_states") return { data: {}, error: null };
    return {
      data: {
        ...sampleSnapshot,
        ceiling: 50000,
        receiptLimit: 8000,
        allowReceiptOverride: true,
        liquidationDueDays: 10,
      },
      error: null,
    };
  });

  await render(
    <ToastProvider>
      <OfficePettyCash office="office-a" />
    </ToastProvider>,
  );

  expect(
    await screen.findByText(
      /₱50,000\.00 cap · ₱8,000\.00\/receipt \(override allowed\) · 10-day window/,
    ),
  ).toBeOnTheScreen();
});

test("token-first dynamic workflow lets a non-Head custom role approve pending office petty cash via advanceWorkflowToken", async () => {
  mockProfile = {
    id: "budget-officer-1",
    role: "member",
    org_id: "office-a",
    is_active: true,
  };
  const pendingReq = {
    id: "req-wf-1",
    requester: "member-9",
    requesterName: "Pedro Cruz",
    purpose: "Emergency Generator Fuel",
    amount: 4000,
    spent: 0,
    status: "pending",
    receipts: [],
    canApproveWorkflow: true,
    workflowTokenId: "tok-opc-1",
    workflowStageLabel: "Budget Officer Review",
  };
  mockRpc.mockImplementation(async (fn: unknown) => {
    if (fn === "office_petty_cash_snapshot") {
      return {
        data: { ...sampleSnapshot, requests: [pendingReq] },
        error: null,
      };
    }
    if (fn === "wf_active_entity_states") {
      return {
        data: {
          "req-wf-1": {
            instanceId: "inst-opc-1",
            workflowKey: "office_petty_cash_v2",
            workflowName: "Office Petty Cash",
            instanceStatus: "in_progress",
            tokenId: "tok-opc-1",
            nodeId: "node-bo",
            nodeLabel: "Budget Officer Review",
            targetRoleKey: "budget_officer",
            targetRoleLabel: "Budget Officer",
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
    if (fn === "wf_advance_token") {
      return {
        data: { instance_id: "inst-opc-1", status: "in_progress" },
        error: null,
      };
    }
    return { data: null, error: null };
  });

  await render(
    <ToastProvider>
      <OfficePettyCash office="office-a" />
    </ToastProvider>,
  );

  expect(
    await screen.findByText("Stage 1/2 · Budget Officer Review"),
  ).toBeOnTheScreen();
  expect(screen.getByText("1 of 2 approved")).toBeOnTheScreen();
  expect(screen.getByText(/Due 12\/09\/2026/)).toBeOnTheScreen();
  // Legacy duplicate approve button must be suppressed
  expect(
    screen.queryByRole("button", {
      name: "Approve request for Emergency Generator Fuel",
    }),
  ).toBeNull();

  await fireEvent.press(screen.getByRole("button", { name: "Approve" }));

  await waitFor(() => {
    expect(mockRpc).toHaveBeenCalledWith("wf_advance_token", {
      p_token_id: "tok-opc-1",
      p_action: "approve",
      p_remarks: "",
    });
  });
  expect(mockRpc).not.toHaveBeenCalledWith(
    "office_petty_cash_command",
    expect.anything(),
  );
});

test("unassigned released advance shows overdue Manila countdown and submits 1-step Return unused cash", async () => {
  mockProfile = {
    id: "member-1",
    role: "member",
    org_id: "office-a",
    is_active: true,
  };
  const releasedUnassigned = {
    id: "req-unassigned",
    requester: "member-1",
    requesterName: "Juan Dela Cruz",
    purpose: "Cancelled Barangay Seminar Snacks",
    amount: 2000,
    spent: 0,
    assignedAmount: 0,
    status: "released",
    liquidation_due_at: "2026-12-01T08:00:00Z",
    receipts: [],
  };
  mockRpc.mockImplementation(async (fn: unknown) => {
    if (fn === "office_petty_cash_snapshot") {
      return {
        data: { ...sampleSnapshot, requests: [releasedUnassigned] },
        error: null,
      };
    }
    if (fn === "wf_active_entity_states") return { data: {}, error: null };
    return { data: { ok: true }, error: null };
  });

  await render(
    <ToastProvider>
      <OfficePettyCash office="office-a" />
    </ToastProvider>,
  );

  expect(
    await screen.findByText(
      "Not assigned to any task/subtask — return unused cash",
    ),
  ).toBeOnTheScreen();
  expect(screen.getByText(/Overdue by/)).toBeOnTheScreen();
  expect(
    screen.queryByRole("button", {
      name: "Submit receipts for Cancelled Barangay Seminar Snacks",
    }),
  ).toBeNull();

  await fireEvent.press(
    screen.getByRole("button", {
      name: "Return unused cash for Cancelled Barangay Seminar Snacks",
    }),
  );
  expect(screen.getByText("Return unused petty cash")).toBeOnTheScreen();
  await fireEvent.changeText(
    screen.getByLabelText(/Return reason \/ transaction reference/),
    "Activity postponed by barangay council",
  );
  await fireEvent.press(
    screen.getByRole("button", { name: "Return unused cash" }),
  );

  await waitFor(() => {
    expect(mockRpc).toHaveBeenCalledWith(
      "office_petty_cash_command",
      expect.objectContaining({
        p_office: "office-a",
        p_action: "receipts",
        p_data: expect.objectContaining({
          request: "req-unassigned",
          receipts: [],
          reference: "Activity postponed by barangay council",
        }),
      }),
    );
  });
});

test("Head fallback settlement settles returned unused cash in 1 step with optional receiving OR", async () => {
  mockProfile = {
    id: "head-1",
    role: "head",
    org_id: "office-a",
    is_active: true,
  };
  const fallbackReq = {
    id: "req-fallback-1",
    requester: "staff-1",
    requesterName: "Accounting Staff",
    purpose: "Urgent Electrical Breaker Replacement",
    amount: 3000,
    spent: 1000,
    returned_amount: 2000,
    status: "receipt_approved",
    canSettle: false,
    headCanSettle: true,
    returnHeadFallback: true,
    settlementBlocked: true,
    headNotified: true,
    refund_receipt_number: "OR-7788",
    refund_date: "2026-12-07",
    receipts: [],
  };
  mockRpc.mockImplementation(async (fn: unknown) => {
    if (fn === "office_petty_cash_snapshot") {
      return {
        data: { ...sampleSnapshot, requests: [fallbackReq] },
        error: null,
      };
    }
    if (fn === "wf_active_entity_states") return { data: {}, error: null };
    return { data: { ok: true }, error: null };
  });

  await render(
    <ToastProvider>
      <OfficePettyCash office="office-a" />
    </ToastProvider>,
  );

  expect(
    await screen.findByText(
      /Returning ₱2,000\.00 — awaiting Head fallback confirmation & settlement/,
    ),
  ).toBeOnTheScreen();
  expect(screen.getByText(/Refund OR: OR-7788/)).toBeOnTheScreen();
  expect(
    screen.queryByText(/Staff cannot settle their own petty cash/i),
  ).toBeNull();

  await fireEvent.press(
    screen.getByRole("button", {
      name: "Settle petty cash (Head fallback) for Urgent Electrical Breaker Replacement",
    }),
  );
  expect(
    screen.getByText(/Audited Head fallback settlement/i),
  ).toBeOnTheScreen();
  await fireEvent.press(
    screen.getByRole("button", { name: "Confirm Head fallback settlement" }),
  );

  await waitFor(() => {
    expect(mockRpc).toHaveBeenCalledWith(
      "office_petty_cash_command",
      expect.objectContaining({
        p_office: "office-a",
        p_action: "settle",
        p_data: expect.objectContaining({
          request: "req-fallback-1",
          returnReference: "OR-7788",
        }),
      }),
    );
  });
});
