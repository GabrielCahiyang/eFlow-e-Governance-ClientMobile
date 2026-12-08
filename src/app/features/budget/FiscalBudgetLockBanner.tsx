import { StyleSheet } from "react-native";
import Lock from "lucide-react-native/icons/lock";
import LockOpen from "lucide-react-native/icons/lock-open";
import ShieldCheck from "lucide-react-native/icons/shield-check";
import {
  DetailGroup,
  LabelValue,
  Notice,
  withOpacity,
} from "../../components/ui";
import { View } from "../../components/ui/Primitives";
import { Text } from "../../components/ui/Typography";
import { useAppearance, useTheme } from "../../components/ui/Appearance";
import { formatManilaDateTime } from "../../../core/web/app/shared/calendarDisplay";
import { formatPeso } from "../../../core/web/app/shared/currency";
import type { SyncedApprovalThresholdRule } from "../../../core/web/app/features/budget/types";
import type { WorkflowBudgetMonetaryLockStatus } from "../../../core/web/app/features/workflows/types";
import type { OfficeFinancialSummaryData } from "./officeFinancialSummary";

const WORKFLOW_THRESHOLD_LABELS: Record<string, string> = {
  petty_cash_request: "Task cash requests",
  office_petty_cash: "Revolving petty cash",
  project_funding: "Project funding",
  project_opening: "Project opening",
  project_closeout: "Project closeout",
  task_submission: "Task submission",
  subtask_submission: "Subtask submission",
};

function operatorSymbol(op: SyncedApprovalThresholdRule["op"]): string {
  switch (op) {
    case "gt":
      return ">";
    case "gte":
      return "≥";
    case "lt":
      return "<";
    case "lte":
      return "≤";
    default:
      return "≥";
  }
}

function thresholdFlowLabel(key: string): string {
  return (
    WORKFLOW_THRESHOLD_LABELS[key] ??
    key
      .replace(/_/g, " ")
      .replace(/\b\w/g, (ch) => ch.toUpperCase())
  );
}

/**
 * Displays the current Office fiscal budget lock pill (`Locked` vs `Draft`) and
 * read-only Rule 6 monetary controls / synced approval thresholds from Office Budget
 * and `wf_budget_monetary_lock_status`.
 */
export function FiscalBudgetLockBanner({
  orgId,
  fiscalYear,
  summary,
  monetaryLock,
}: {
  orgId: string;
  fiscalYear: number;
  summary: OfficeFinancialSummaryData;
  monetaryLock: WorkflowBudgetMonetaryLockStatus | null;
}) {
  const palette = useTheme();
  const { isDark } = useAppearance();

  const matchingLockedEntry = monetaryLock?.lockedBudgets.find(
    (entry) => entry.orgId === orgId && entry.fiscalYear === fiscalYear,
  );
  const matchingUnlockedEntry = monetaryLock?.unlockedBudgets.find(
    (entry) => entry.orgId === orgId && entry.fiscalYear === fiscalYear,
  );

  const effectiveStatus: "locked" | "draft" | undefined =
    summary.status ??
    (matchingLockedEntry
      ? "locked"
      : matchingUnlockedEntry
        ? "draft"
        : monetaryLock && monetaryLock.fiscalYear === fiscalYear
          ? monetaryLock.locked
            ? "locked"
            : "draft"
          : undefined);

  const perReceiptLimit =
    summary.perReceiptLimit ??
    matchingLockedEntry?.perReceiptLimit ??
    matchingUnlockedEntry?.perReceiptLimit ??
    monetaryLock?.perReceiptLimit;

  const allowOverride =
    summary.allowReceiptLimitOverride ??
    matchingLockedEntry?.allowReceiptLimitOverride ??
    matchingUnlockedEntry?.allowReceiptLimitOverride ??
    monetaryLock?.allowReceiptLimitOverride;

  const liquidationDueDays =
    summary.liquidationDueDays ??
    matchingLockedEntry?.liquidationDueDays ??
    matchingUnlockedEntry?.liquidationDueDays ??
    monetaryLock?.liquidationDueDays;

  const pettyCashCap = monetaryLock?.officePettyCashCap;

  const rawThresholds =
    (summary.approvalFlowThresholds &&
    Object.keys(summary.approvalFlowThresholds).length > 0
      ? summary.approvalFlowThresholds
      : undefined) ??
    (matchingLockedEntry?.approvalFlowThresholds &&
    Object.keys(matchingLockedEntry.approvalFlowThresholds).length > 0
      ? matchingLockedEntry.approvalFlowThresholds
      : undefined) ??
    (monetaryLock?.publishedThresholds &&
    Object.keys(monetaryLock.publishedThresholds).length > 0
      ? monetaryLock.publishedThresholds
      : undefined);

  const thresholdRows = rawThresholds
    ? Object.entries(rawThresholds).flatMap(([flowKey, rules]) =>
        (rules ?? []).map((rule, index) => ({
          key: `${flowKey}:${rule.nodeKey || index}`,
          flowLabel: thresholdFlowLabel(flowKey),
          ruleLabel: rule.label || "Amount threshold",
          formatted: `${operatorSymbol(rule.op)} ${formatPeso(rule.value)}`,
        })),
      )
    : [];

  const lastSyncAt =
    summary.lastWorkflowThresholdSyncAt ??
    matchingLockedEntry?.lastWorkflowThresholdSyncAt ??
    null;

  if (!effectiveStatus && !perReceiptLimit && !pettyCashCap && thresholdRows.length === 0) {
    return null;
  }

  const isLocked = effectiveStatus === "locked";
  const pillBg = isLocked ? palette.successSoft : palette.warningSoft;
  const pillFg = isLocked ? palette.success : palette.warning;
  const insetSurface = isDark
    ? withOpacity(palette.background, 0.72)
    : "#f7f9fd";

  return (
    <View style={s.root}>
      {effectiveStatus && (
        <View style={s.statusRow}>
          <View
            accessibilityRole="text"
            accessibilityLabel={`Fiscal budget status: ${isLocked ? "Locked" : "Draft"}`}
            style={[
              s.pill,
              {
                backgroundColor: pillBg,
                borderColor: withOpacity(pillFg, 0.28),
              },
            ]}
          >
            {isLocked ? (
              <Lock size={12} color={pillFg} />
            ) : (
              <LockOpen size={12} color={pillFg} />
            )}
            <Text style={[s.pillText, { color: pillFg }]}>
              {isLocked ? "Locked" : "Draft"}
            </Text>
          </View>
          <Text style={[s.statusMeta, { color: palette.mutedLabel }]}>
            {isLocked
              ? "Rule 6 single-source lock active"
              : "Draft fiscal budget · editable on Web"}
          </Text>
        </View>
      )}

      {effectiveStatus && (
        <Notice tone={isLocked ? "info" : "warning"}>
          {isLocked
            ? "Monetary ceilings and Approval Flow thresholds are locked to this Office Budget (read-only on Mobile)."
            : "Cash requests stay closed until this fiscal budget is locked on Web."}
        </Notice>
      )}

      {(pettyCashCap != null ||
        perReceiptLimit != null ||
        liquidationDueDays != null) && (
        <DetailGroup>
          {pettyCashCap != null && pettyCashCap > 0 && (
            <LabelValue
              label="Petty cash ceiling"
              value={formatPeso(pettyCashCap)}
            />
          )}
          {perReceiptLimit != null && perReceiptLimit > 0 && (
            <LabelValue
              label="Single-receipt limit"
              value={`${formatPeso(perReceiptLimit)}${
                allowOverride === true
                  ? " · override w/ reason"
                  : allowOverride === false
                    ? " · strict"
                    : ""
              }`}
            />
          )}
          {liquidationDueDays != null && liquidationDueDays > 0 && (
            <LabelValue
              label="Liquidation window"
              value={`${liquidationDueDays} ${liquidationDueDays === 1 ? "day" : "days"}`}
            />
          )}
        </DetailGroup>
      )}

      {thresholdRows.length > 0 && (
        <View
          style={[
            s.thresholdsBox,
            {
              backgroundColor: insetSurface,
              borderColor: palette.border,
            },
          ]}
        >
          <View style={s.thresholdsHeader}>
            <ShieldCheck size={14} color={palette.primary} />
            <Text style={[s.thresholdsTitle, { color: palette.text }]}>
              Synced approval thresholds
            </Text>
          </View>
          <DetailGroup inset={false}>
            {thresholdRows.map((row) => (
              <LabelValue
                key={row.key}
                label={`${row.flowLabel} · ${row.ruleLabel}`}
                value={row.formatted}
              />
            ))}
            {lastSyncAt && (
              <LabelValue
                label="Last synced (Asia/Manila)"
                value={formatManilaDateTime(lastSyncAt)}
              />
            )}
          </DetailGroup>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: {
    gap: 10,
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  pillText: {
    fontSize: 12,
    fontWeight: "700",
  },
  statusMeta: {
    fontSize: 12,
    fontWeight: "500",
    flexShrink: 1,
  },
  thresholdsBox: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  thresholdsHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  thresholdsTitle: {
    fontSize: 13,
    fontWeight: "700",
  },
});
