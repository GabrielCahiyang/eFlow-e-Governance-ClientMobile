import { expect, jest, test } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { BudgetReleaseHistory } from "../BudgetReleaseHistory";
import { fetchBudgetSections } from "../../../../core/web/app/features/budget/services/budgetSectionService";

jest.mock("../useOfficeFinanceUpdates", () => ({
  useOfficeFinanceUpdates: jest.fn(),
}));
jest.mock("../../../../platform/supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: "accountant" } } },
      }),
    },
    rpc: async () => ({
      data: { orgId: "office", fiscalYear: 2026, status: "locked" },
    }),
  },
}));
jest.mock("../../../../core/web/app/shared/calendarDates", () => ({
  ...jest.requireActual<
    typeof import("../../../../core/web/app/shared/calendarDates")
  >("../../../../core/web/app/shared/calendarDates"),
  getPhilippineCalendarDate: () => "2026-11-13",
}));
jest.mock(
  "../../../../core/web/app/features/budget/services/budgetSectionService",
  () => ({
    fetchBudgetSections: jest.fn(),
  }),
);

const snapshot = (version: number) =>
  ({
    sectionsAvailable: true,
    itemizedCashAvailable: true,
    sectionsVersion: version,
    releaseScheduleAvailable: true,
    sections: [
      {
        id: "account",
        name: "Supplies",
        releaseSchedule: [
          { id: "due", date: "2026-11-13", amount: 25000, status: "pending" },
          { id: "later", date: "2026-11-25", amount: 25000, status: "pending" },
        ],
      },
    ],
  }) as unknown as Awaited<ReturnType<typeof fetchBudgetSections>>;

test("scheduled releases render automatically without legacy manual confirmation buttons", async () => {
  jest.mocked(fetchBudgetSections).mockResolvedValue(snapshot(4));
  await render(
    <BudgetReleaseHistory
      actor="accountant"
      office="office"
      year={2026}
      onChanged={async () => {}}
    />,
  );
  expect(await screen.findByText("Release due")).toBeOnTheScreen();
  expect(screen.getByText("Scheduled")).toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: "Confirm availability" }),
  ).toBeNull();
  expect(
    screen.getByText(/each scheduled amount becomes available on its/i),
  ).toBeOnTheScreen();
});

test("renders Card v2 badge, Status pills, day filter toggle, and version history", async () => {
  jest.mocked(fetchBudgetSections).mockResolvedValue({
    ...snapshot(4),
    budgetVersions: [
      {
        version: 4,
        total: 50000,
        actorName: "Maria Santos",
        createdAt: "2026-11-10T00:00:00Z",
        reason: "Initial allocation",
        accounts: [{ id: "account", name: "Supplies", amount: 50000 }],
      },
    ],
  } as unknown as Awaited<ReturnType<typeof fetchBudgetSections>>);

  await render(
    <BudgetReleaseHistory
      actor="accountant"
      office="office"
      year={2026}
      onChanged={async () => {}}
    />,
  );

  expect(await screen.findByText("2 releases")).toBeOnTheScreen();
  expect(screen.getByLabelText("Status: Release due")).toBeOnTheScreen();
  expect(screen.getByLabelText("Status: Scheduled")).toBeOnTheScreen();

  // Filter to Nov 13 only
  await fireEvent.press(
    screen.getByRole("button", { name: "2026-11-13, 1 releases" }),
  );
  expect(screen.getByText("1 release")).toBeOnTheScreen();
  expect(screen.queryByLabelText("Status: Scheduled")).toBeNull();

  // Clear day filter
  await fireEvent.press(
    screen.getByRole("button", { name: "Show whole month" }),
  );
  expect(screen.getByText("2 releases")).toBeOnTheScreen();

  // Version card and expandable history
  expect(screen.getByText("Office Budget · V4")).toBeOnTheScreen();
  await fireEvent.press(
    screen.getByRole("button", { name: "Show version history" }),
  );
  expect(screen.getByText("Version 4")).toBeOnTheScreen();
});
