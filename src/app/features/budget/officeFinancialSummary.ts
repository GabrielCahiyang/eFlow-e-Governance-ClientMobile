import { supabase } from "../../../platform/supabase";
import { mapSyncedApprovalThresholds } from "../../../core/web/app/features/budget/services/budgetMappers";
import type { SyncedApprovalThresholdMap } from "../../../core/web/app/features/budget/types";
import { fetchBudgetMonetaryLockStatus } from "../../../core/web/app/features/workflows/services/workflowService";
import type { WorkflowBudgetMonetaryLockStatus } from "../../../core/web/app/features/workflows/types";

async function fetchDepartmentSummary(office: string, year: number) {
  const { data, error } = await supabase.rpc("department_budget_summary", {
    p_org_id: office,
    p_fiscal_year: year,
  });
  if (error) throw error;
  if (!data) return null;
  if (
    Array.isArray(data) ||
    !data.id ||
    data.orgId !== office ||
    Number(data.fiscalYear) !== year
  )
    throw new Error("Could not verify this Office and fiscal year.");
  const amount = (value: unknown) =>
    (typeof value === "number" ||
      (typeof value === "string" && !!value.trim())) &&
    Number.isFinite(Number(value))
      ? Number(value)
      : undefined;
  return { data, amount };
}

export type OfficeFinancialSummaryData = {
  approved?: number;
  released?: number;
  pending?: number;
  settled?: number;
  available?: number;
  status?: "draft" | "locked";
  perReceiptLimit?: number;
  allowReceiptLimitOverride?: boolean;
  liquidationDueDays?: number;
  approvalFlowThresholds?: SyncedApprovalThresholdMap;
  lastWorkflowThresholdSyncAt?: string | null;
  lastWorkflowThresholdSyncSummary?: string | null;
};

export async function officeFinancialSummary(
  office: string,
  year: number,
): Promise<OfficeFinancialSummaryData | null> {
  const result = await fetchDepartmentSummary(office, year);
  if (!result) return null;
  const { data, amount } = result;
  const status =
    data.status === "locked" || data.status === "draft"
      ? (data.status as "draft" | "locked")
      : undefined;
  const perReceiptLimit = amount(
    data.perReceiptLimit ?? data.pettyCashRequestLimit,
  );
  const allowReceiptLimitOverride =
    typeof data.allowReceiptLimitOverride === "boolean"
      ? data.allowReceiptLimitOverride
      : undefined;
  const liquidationDueDays = amount(data.liquidationDueDays);
  const approvalFlowThresholds = mapSyncedApprovalThresholds(
    data.approvalFlowThresholds,
  );
  const lastWorkflowThresholdSyncAt =
    typeof data.lastWorkflowThresholdSyncAt === "string"
      ? data.lastWorkflowThresholdSyncAt
      : undefined;
  const lastWorkflowThresholdSyncSummary =
    typeof data.lastWorkflowThresholdSyncSummary === "string"
      ? data.lastWorkflowThresholdSyncSummary
      : undefined;
  return {
    approved: amount(data.approvedAmount),
    released: amount(data.budgetReleasedAmount),
    pending: amount(data.heldAmount),
    settled: amount(data.spentAmount),
    available: amount(data.availableAmount),
    ...(status !== undefined ? { status } : {}),
    ...(perReceiptLimit !== undefined ? { perReceiptLimit } : {}),
    ...(allowReceiptLimitOverride !== undefined
      ? { allowReceiptLimitOverride }
      : {}),
    ...(liquidationDueDays !== undefined ? { liquidationDueDays } : {}),
    ...(approvalFlowThresholds !== undefined ? { approvalFlowThresholds } : {}),
    ...(lastWorkflowThresholdSyncAt !== undefined
      ? { lastWorkflowThresholdSyncAt }
      : {}),
    ...(lastWorkflowThresholdSyncSummary !== undefined
      ? { lastWorkflowThresholdSyncSummary }
      : {}),
  };
}

/** Reads Rule 6 budget monetary lock status safely without failing overview reads when unavailable. */
export async function readOfficeBudgetMonetaryLock(): Promise<WorkflowBudgetMonetaryLockStatus | null> {
  if (typeof supabase.rpc !== "function") return null;
  try {
    return await fetchBudgetMonetaryLockStatus();
  } catch {
    return null;
  }
}

export type OfficeBudgetPosition = {
  approved?: number;
  released?: number;
  pending?: number;
  settled?: number;
  available?: number;
  committed?: number;
  dailyLimit?: number;
  releasedToday?: number;
  scheduledToday?: number;
  dailyRemaining?: number;
};

/** Full Office budget and daily cash-control position from department_budget_summary. */
export async function officeBudgetPosition(
  office: string,
  year: number,
): Promise<OfficeBudgetPosition | null> {
  const result = await fetchDepartmentSummary(office, year);
  if (!result) return null;
  const { data, amount } = result;
  return {
    approved: amount(data.approvedAmount),
    released: amount(data.budgetReleasedAmount),
    pending: amount(data.heldAmount),
    settled: amount(data.spentAmount),
    available: amount(data.availableAmount),
    committed: amount(data.committedAmount),
    dailyLimit: amount(data.dailyPettyCashReleaseLimit ?? data.pettyCashLimit),
    releasedToday: amount(data.releasedToday),
    scheduledToday: amount(data.scheduledToday),
    dailyRemaining: amount(
      data.dailyReleaseRemaining ?? data.pettyCashAvailable,
    ),
  };
}
