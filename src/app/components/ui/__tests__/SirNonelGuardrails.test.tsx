import { useState } from "react";
import { expect, jest, test } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react-native";
import {
  ActionBlockerGroup,
  Button,
  Field,
  MoneyField,
  dateLabel,
  dateTimeLabel,
  peso,
  recordedPeso,
} from "../index";
import { cashReturnAmounts } from "../../../features/budget/mobileFinanceScope";

test("dateLabel and dateTimeLabel format strictly in Asia/Manila MM/DD/YYYY regardless of UTC day boundary", () => {
  // 2026-11-14T20:45:00Z is Nov 15, 2026 04:45 AM in Asia/Manila (+08:00)
  expect(dateLabel("2026-11-14T20:45:00Z")).toBe("11/15/2026");
  expect(dateTimeLabel("2026-11-14T20:45:00Z")).toBe("11/15/2026, 04:45 AM");
  expect(dateLabel("2026-12-08")).toBe("12/08/2026");
  expect(dateLabel("2026-12-08T12:00:00")).toBe("12/08/2026");
  expect(dateLabel(null)).toBe("—");
  expect(dateTimeLabel("")).toBe("—");
});

test("peso, recordedPeso, and cashReturnAmounts use exact integer centavos without floating-point drift", () => {
  expect(peso(0.1 + 0.2)).toBe("₱0.30");
  expect(peso(-0)).toBe("₱0.00");
  expect(peso(1.005)).toBe("₱1.01");
  expect(recordedPeso(null)).toBe("—");
  expect(recordedPeso(Number.NaN)).toBe("—");
  expect(recordedPeso(12345.67)).toBe("₱12,345.67");

  const clearance = cashReturnAmounts(
    [{ amount: 0.1 }, { amount: 0.2 }, { amount: 1.005 }],
    2,
  );
  expect(clearance).toEqual({
    spent: 1.31,
    returned: 0.69,
    exceedsRelease: false,
  });
});

test("Field renders live bottom-right character counter tied to INPUT_LIMITS and clamps at maxLength", async () => {
  function Harness() {
    const [text, setText] = useState("Hello");
    return (
      <Field
        label="Justification"
        limitKey="REASON"
        value={text}
        onChangeText={setText}
      />
    );
  }

  const view = await render(<Harness />);
  expect(screen.getByText("5 / 1,000")).toBeOnTheScreen();

  function ShortHarness() {
    const [text, setText] = useState("");
    return (
      <Field
        label="Short code"
        maxLength={10}
        showCount
        value={text}
        onChangeText={setText}
      />
    );
  }

  await view.rerender(<ShortHarness />);
  await fireEvent.changeText(
    screen.getByLabelText("Short code"),
    "1234567890EXTRA",
  );
  expect(screen.getByText("10 / 10")).toBeOnTheScreen();
  expect(screen.getByText("Maximum 10 characters reached.")).toBeOnTheScreen();
});

test("MoneyField formats thousand separators live while keeping raw numeric state and rejecting invalid or over-ceiling input", async () => {
  const onChangeSpy = jest.fn<(raw: string) => void>();

  function MoneyHarness() {
    const [raw, setRaw] = useState("");
    return (
      <MoneyField
        label="Requested amount"
        value={raw}
        max={1500.25}
        onChangeText={(next) => {
          onChangeSpy(next);
          setRaw(next);
        }}
      />
    );
  }

  await render(<MoneyHarness />);
  const input = screen.getByLabelText("Requested amount");
  expect(screen.getByText("Max: ₱1,500.25")).toBeOnTheScreen();

  await fireEvent.changeText(input, "1250.5");
  expect(onChangeSpy).toHaveBeenLastCalledWith("1250.5");
  expect(input.props.value).toBe("1,250.5");

  await fireEvent.changeText(input, "-50");
  expect(screen.getByText("Negative amounts are not allowed.")).toBeOnTheScreen();
  expect(onChangeSpy).toHaveBeenLastCalledWith("1250.5");

  await fireEvent.changeText(input, "12.345");
  expect(screen.getByText("Up to 2 decimal places only.")).toBeOnTheScreen();

  await fireEvent.changeText(input, "1500.26");
  expect(onChangeSpy).toHaveBeenLastCalledWith("1500.26");
  expect(
    screen.getByText("Exceeds maximum limit (₱1,500.25)."),
  ).toBeOnTheScreen();
});

test("ActionBlockerGroup hides when clear or busy and opens ActionBlockerSheet explaining why an action is blocked", async () => {
  const onRefresh = jest.fn();

  const view = await render(
    <ActionBlockerGroup
      actionLabel="Complete project"
      blockers={[]}
      onRefresh={onRefresh}
    >
      <Button disabled>Complete project</Button>
    </ActionBlockerGroup>,
  );

  expect(screen.queryByText(/Why is this blocked/)).toBeNull();

  await view.rerender(
    <ActionBlockerGroup
      actionLabel="Complete project"
      blockers={[
        "Waiting for Office Head approval before closing.",
        {
          id: "sod-1",
          category: "separation_of_duties",
          title: "Independent Financial Officer required",
          detail: "You cannot settle your own petty cash liquidation.",
          waitingOn: "Another Accounting Officer",
          amount: 4500.5,
          dueAt: "2026-12-08",
        },
      ]}
      onRefresh={onRefresh}
    >
      <Button disabled>Complete project</Button>
    </ActionBlockerGroup>,
  );

  await fireEvent.press(
    screen.getByRole("button", { name: "Why Complete project is blocked (2)" }),
  );

  expect(
    await screen.findByText("Action blocked: Complete project"),
  ).toBeOnTheScreen();
  expect(
    screen.getByText("2 blockers must be resolved before you can continue."),
  ).toBeOnTheScreen();
  expect(screen.getByText("Waiting for Office Head approval")).toBeOnTheScreen();
  expect(
    screen.getByText("Independent Financial Officer required"),
  ).toBeOnTheScreen();
  expect(screen.getByText("Another Accounting Officer")).toBeOnTheScreen();
  expect(screen.getByText("₱4,500.50")).toBeOnTheScreen();
  expect(screen.getByText("12/08/2026")).toBeOnTheScreen();

  await fireEvent.press(
    screen.getByRole("button", { name: "Recheck blockers" }),
  );
  expect(onRefresh).toHaveBeenCalledTimes(1);
});
