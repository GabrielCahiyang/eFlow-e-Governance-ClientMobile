import { StyleSheet, View } from "react-native";
import CircleAlert from "lucide-react-native/icons/circle-alert";
import CircleCheck from "lucide-react-native/icons/circle-check";
import Coins from "lucide-react-native/icons/coins";
import {
  Card,
  DetailGroup,
  ErrorState,
  LabelValue,
  Loading,
  MetricPair,
  Notice,
  withOpacity,
} from "../../components/ui";
import { useAppearance, useTheme } from "../../components/ui/Appearance";
import { Text } from "../../components/ui/Typography";
import { formatManilaDateTime } from "../../../core/web/app/shared/calendarDisplay";
import { formatPeso, toCentavos } from "../../../core/web/app/shared/currency";
import type { ProjectFinancialCloseoutSummary } from "../../../core/web/app/features/project-setup/types";

export interface ProjectFinancialCloseoutSummaryCardProps {
  summary?: ProjectFinancialCloseoutSummary | null;
  loading?: boolean;
  error?: unknown;
  mode?: "completion" | "archive" | "overview";
  onRetry?: () => void;
}

/**
 * Native centavo-exact financial closeout & returned-budget reconciliation card.
 * Mirrors Web's ProjectFinancialCloseoutCard (`Certified == Actual Spent + Returned`).
 */
export function ProjectFinancialCloseoutSummaryCard({
  summary,
  loading = false,
  error,
  mode = "overview",
  onRetry,
}: ProjectFinancialCloseoutSummaryCardProps) {
  const palette = useTheme();
  const { isDark } = useAppearance();

  if (loading && !summary) {
    return (
      <Card
        flat
        title="Financial closeout record"
        icon={<Coins size={16} color={palette.primary} />}
      >
        <Loading label="Loading financial closeout summary" layout="summary" />
      </Card>
    );
  }

  if (error) {
    return (
      <Card
        flat
        title="Financial closeout record"
        icon={<Coins size={16} color={palette.primary} />}
      >
        <ErrorState error={error} retry={onRetry} />
      </Card>
    );
  }

  if (!summary) return null;

  const totalCertifiedCentavos = toCentavos(summary.totalCertifiedBudget);
  const supplementalCentavos = toCentavos(summary.supplementalBudgetAdded);
  const actualSpentCentavos = toCentavos(summary.actualSpent);
  const returnedCentavos = toCentavos(summary.returnedToOfficeBudget);
  const unreturnedCentavos = toCentavos(summary.unreturnedBalance);
  const hasSupplemental = supplementalCentavos > 0;
  const hasUnreturned = unreturnedCentavos > 0;
  const isUnfunded = summary.fundingNotRequired && totalCertifiedCentavos === 0;
  const isBalanced =
    !hasUnreturned &&
    totalCertifiedCentavos === actualSpentCentavos + returnedCentavos;
  const hasTaskAdvances =
    toCentavos(summary.taskCashReleased) > 0 ||
    toCentavos(summary.taskCashReturned) > 0;

  const title =
    mode === "completion"
      ? "Financial closeout record (to be sealed)"
      : mode === "archive"
        ? "Financial closeout record (archived)"
        : "Financial closeout summary";

  const badge = isUnfunded
    ? "No Office Budget required"
    : hasUnreturned
      ? `${formatPeso(summary.unreturnedBalance)} unreturned`
      : "Reconciled · ₱0.00 unreturned";
  const badgeTone = isUnfunded
    ? "neutral"
    : hasUnreturned
      ? "warning"
      : "success";

  const insetSurface = isDark
    ? withOpacity(palette.background, 0.72)
    : "#f7f9fd";

  return (
    <Card
      flat
      title={title}
      icon={<Coins size={16} color={palette.primary} />}
      badge={badge}
      badgeTone={badgeTone}
      style={{ gap: 12 }}
    >
      {isUnfunded ? (
        <Notice>
          This project operated without Office Budget funding. No project funds
          were committed, spent, or returned.
        </Notice>
      ) : (
        <>
          <View
            accessibilityRole="text"
            style={[
              styles.statusPill,
              {
                backgroundColor: hasUnreturned
                  ? palette.warningSoft
                  : palette.successSoft,
                borderColor: withOpacity(
                  hasUnreturned ? palette.warning : palette.success,
                  0.28,
                ),
              },
            ]}
          >
            {hasUnreturned ? (
              <CircleAlert size={14} color={palette.warning} />
            ) : (
              <CircleCheck size={14} color={palette.success} />
            )}
            <Text
              style={[
                styles.statusText,
                { color: hasUnreturned ? palette.warning : palette.success },
              ]}
            >
              {hasUnreturned
                ? `${formatPeso(summary.unreturnedBalance)} must be returned to Office Budget before completion`
                : isBalanced
                  ? `Certified (${formatPeso(summary.totalCertifiedBudget)}) = Actual spent (${formatPeso(summary.actualSpent)}) + Returned (${formatPeso(summary.returnedToOfficeBudget)})`
                  : "All project balances reconciled"}
            </Text>
          </View>

          <MetricPair
            items={[
              {
                key: "before",
                label: "Budget before activation",
                value: formatPeso(summary.budgetBeforeActivation),
              },
              {
                key: "spent",
                label: "Actual money spent",
                value: formatPeso(summary.actualSpent),
              },
            ]}
          />

          <MetricPair
            items={[
              {
                key: "returned",
                label: "Returned to Office Budget",
                value: formatPeso(summary.returnedToOfficeBudget),
                tone: returnedCentavos > 0 ? "success" : "neutral",
              },
              hasSupplemental
                ? {
                    key: "supplemental",
                    label: "Supplemental added",
                    value: `+${formatPeso(summary.supplementalBudgetAdded)}`,
                    tone: "info",
                  }
                : {
                    key: "unreturned",
                    label: "Unreturned balance",
                    value: formatPeso(summary.unreturnedBalance),
                    tone: hasUnreturned ? "warning" : "success",
                  },
            ]}
          />

          {hasSupplemental && (
            <DetailGroup>
              <LabelValue
                label="Total certified budget"
                value={formatPeso(summary.totalCertifiedBudget)}
              />
              <LabelValue
                label="Unreturned balance"
                value={formatPeso(summary.unreturnedBalance)}
                tone={hasUnreturned ? "warning" : "success"}
              />
            </DetailGroup>
          )}

          {summary.sources.length > 0 && (
            <View style={{ gap: 8 }}>
              <Text
                style={[styles.sectionCaption, { color: palette.mutedLabel }]}
              >
                FUNDING SOURCES ({summary.sources.length})
              </Text>
              {summary.sources.map((src) => {
                const srcReturned = toCentavos(src.returnedToOfficeBudget) > 0;
                const srcSupplemental = toCentavos(src.supplementalAdded) > 0;
                const returnedTimestamp = src.lastReturnedAt
                  ? formatManilaDateTime(src.lastReturnedAt, "")
                  : "";
                return (
                  <View
                    key={src.sourceId || src.partitionId}
                    style={[
                      styles.sourceCard,
                      {
                        backgroundColor: insetSurface,
                        borderColor: palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.sourceTitle, { color: palette.text }]}
                    >
                      {src.name} · FY {src.fiscalYear}
                    </Text>
                    <DetailGroup inset={false}>
                      <LabelValue
                        label="Before activation"
                        value={formatPeso(src.budgetBeforeActivation)}
                      />
                      {srcSupplemental && (
                        <LabelValue
                          label="Supplemental added"
                          value={`+${formatPeso(src.supplementalAdded)}`}
                        />
                      )}
                      <LabelValue
                        label="Actual spent"
                        value={formatPeso(src.actualSpent)}
                      />
                      <LabelValue
                        label="Returned to Office Budget"
                        value={formatPeso(src.returnedToOfficeBudget)}
                        tone={srcReturned ? "success" : undefined}
                      />
                    </DetailGroup>
                    {srcReturned && (returnedTimestamp || src.lastReturnedByName) && (
                      <Text
                        style={[
                          styles.sourceMeta,
                          { color: palette.mutedLabel },
                        ]}
                      >
                        Returned
                        {returnedTimestamp ? ` ${returnedTimestamp}` : ""}
                        {src.lastReturnedByName
                          ? ` by ${src.lastReturnedByName}`
                          : ""}
                      </Text>
                    )}
                  </View>
                );
              })}
            </View>
          )}

          {hasTaskAdvances && (
            <Text style={[styles.footnote, { color: palette.mutedLabel }]}>
              Task cash advances settled: {formatPeso(summary.taskCashReleased)}{" "}
              released · {formatPeso(summary.actualSpent)} verified expenses ·{" "}
              {formatPeso(summary.taskCashReturned)} unused task cash returned
              at Accounting settlement (already included in the project balance
              above).
            </Text>
          )}
        </>
      )}

      {(summary.activatedAt || summary.completedAt || summary.archivedAt) && (
        <DetailGroup>
          {summary.activatedAt && (
            <LabelValue
              label="Activated"
              value={formatManilaDateTime(summary.activatedAt, "—")}
            />
          )}
          {summary.completedAt && (
            <LabelValue
              label="Completed"
              value={formatManilaDateTime(summary.completedAt, "—")}
            />
          )}
          {summary.archivedAt && (
            <LabelValue
              label="Archived"
              value={formatManilaDateTime(summary.archivedAt, "—")}
            />
          )}
        </DetailGroup>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  statusPill: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  statusText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  sectionCaption: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.6,
  },
  sourceCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  sourceTitle: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: "700",
  },
  sourceMeta: {
    fontSize: 11.5,
    lineHeight: 16,
  },
  footnote: {
    fontSize: 11.5,
    lineHeight: 16,
    fontVariant: ["tabular-nums"],
  },
});
