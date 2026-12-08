import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import ArrowUpRight from "lucide-react-native/icons/arrow-up-right";
import Banknote from "lucide-react-native/icons/banknote";
import Check from "lucide-react-native/icons/check";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import CircleAlert from "lucide-react-native/icons/circle-alert";
import CircleCheck from "lucide-react-native/icons/circle-check";
import CircleX from "lucide-react-native/icons/circle-x";
import Clock3 from "lucide-react-native/icons/clock-3";
import GitBranch from "lucide-react-native/icons/git-branch";
import RotateCcw from "lucide-react-native/icons/rotate-ccw";
import { radius, space, withOpacity } from "../../components/ui";
import { useTheme } from "../../components/ui/Appearance";
import { Text } from "../../components/ui/Typography";
import { formatManilaDateTime } from "../../../core/web/app/shared/calendarDisplay";
import type {
  WorkflowApprovalJourney,
  WorkflowFinancialSettlementSummary,
} from "../../../core/web/app/features/workflows/types";
import { ApprovalFlowTrackerSheet } from "./ApprovalFlowTrackerSheet";
import { useEntityApprovalJourney } from "./useWorkflowStates";

function formatNameList(names: readonly string[], fallback: string): string {
  if (names.length === 0) return fallback;
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} or ${names[1]}`;
  return `${names[0]}, ${names[1]} +${names.length - 2}`;
}

export interface ApprovalJourneyStripProps {
  entityType: string;
  entityId: string;
  entityTitle?: string;
  /** Optional pre-fetched journey (avoids duplicate fetches when parent already holds it). */
  journey?: WorkflowApprovalJourney | null;
  /** Optional financial clearance summary — ONLY shown when hasFinancialActivity is true. */
  financialSettlement?: WorkflowFinancialSettlementSummary | null;
  /** Optional compact padding when embedded inside a tight card or header. */
  compact?: boolean;
  /** Optional callback when journey state updates. */
  onJourneyLoaded?: (journey: WorkflowApprovalJourney | null) => void;
}

/**
 * Compact, pressable native approval progress card that scales automatically
 * from 1 to 10+ stages. Pressing anywhere opens the read-only ApprovalFlowTrackerSheet.
 */
export function ApprovalJourneyStrip({
  entityType,
  entityId,
  entityTitle,
  journey: externalJourney,
  financialSettlement = null,
  compact = false,
  onJourneyLoaded,
}: ApprovalJourneyStripProps) {
  const palette = useTheme();
  const [sheetOpen, setSheetOpen] = useState(false);

  const isControlled = externalJourney !== undefined;
  const loaded = useEntityApprovalJourney(
    entityType,
    entityId,
    !isControlled,
    null,
  );
  const journey = isControlled ? externalJourney : loaded.journey;

  useEffect(() => {
    if (!isControlled && onJourneyLoaded) {
      onJourneyLoaded(loaded.journey);
    }
  }, [isControlled, loaded.journey, onJourneyLoaded]);

  const activeStage = useMemo(
    () => journey?.stages.find((stage) => stage.status === "active") ?? null,
    [journey],
  );
  const nextStage = useMemo(
    () => journey?.stages.find((stage) => stage.status === "upcoming") ?? null,
    [journey],
  );
  const remainingAfterNext = useMemo(() => {
    if (!journey || !nextStage) return 0;
    return journey.stages.filter(
      (stage) =>
        stage.status === "upcoming" && stage.stepNumber > nextStage.stepNumber,
    ).length;
  }, [journey, nextStage]);

  const showFinanceRow = Boolean(
    financialSettlement &&
      financialSettlement.hasFinancialActivity &&
      financialSettlement.state !== "not_applicable",
  );

  if (!journey) return null;

  const totalSteps = Math.max(journey.totalSteps, journey.stages.length);
  const useCompactRail = totalSteps > 3;

  const statusPill =
    journey.status === "completed"
      ? {
          label: "Approved",
          bg: palette.successSoft,
          border: withOpacity(palette.success, 0.35),
          text: palette.success,
        }
      : journey.status === "cancelled"
        ? {
            label: "Cancelled",
            bg: palette.background,
            border: palette.border,
            text: palette.muted,
          }
        : journey.status === "rejected"
        ? {
            label: "Declined",
            bg: palette.dangerSoft,
            border: withOpacity(palette.danger, 0.4),
            text: palette.danger,
          }
        : journey.status === "returned"
          ? {
              label: "Changes requested",
              bg: palette.warningSoft,
              border: withOpacity(palette.warning, 0.45),
              text: palette.warning,
            }
          : activeStage && totalSteps > 1
            ? {
                label: `Stage ${activeStage.stepNumber} of ${totalSteps}`,
                bg: palette.warningSoft,
                border: withOpacity(palette.warning, 0.4),
                text: palette.warning,
              }
            : {
                label: "Pending approval",
                bg: palette.warningSoft,
                border: withOpacity(palette.warning, 0.4),
                text: palette.warning,
              };

  const activeNames = activeStage
    ? formatNameList(
        activeStage.assignees.map((person) => person.fullName),
        activeStage.targetRoleLabel || "Assigned reviewer",
      )
    : "";
  const nextNames = nextStage
    ? formatNameList(
        nextStage.assignees.map((person) => person.fullName),
        nextStage.targetRoleLabel || "Next reviewer",
      )
    : "";

  const headline =
    journey.status === "completed"
      ? `All ${totalSteps} ${totalSteps === 1 ? "approval stage" : "approval stages"} completed`
      : journey.status === "cancelled"
        ? "Approval flow cancelled"
        : journey.status === "rejected"
        ? `Declined · ${journey.terminalLabel}`
        : journey.status === "returned"
          ? "Returned to submitter for revisions"
          : activeStage
            ? `${totalSteps > 1 ? `${activeStage.stepNumber}. ` : ""}${activeStage.label} — Waiting on ${activeNames}`
            : "Approval in progress";

  const sublineParts: string[] = [];
  if (journey.status === "in_progress") {
    if (journey.completedSteps > 0) {
      sublineParts.push(`${journey.completedSteps} approved`);
    }
    if (nextStage) {
      sublineParts.push(
        `Next: ${nextStage.stepNumber}. ${nextStage.label} (${nextNames}${
          nextStage.slaHours ? ` · ${nextStage.slaHours}h SLA` : ""
        })`,
      );
      if (remainingAfterNext > 0) {
        sublineParts.push(
          `+${remainingAfterNext} more ${remainingAfterNext === 1 ? "stage" : "stages"}`,
        );
      }
    } else if (activeStage) {
      sublineParts.push(`Final step before ${journey.terminalLabel}`);
    }
    if (activeStage?.dueAt) {
      sublineParts.push(`Due ${formatManilaDateTime(activeStage.dueAt)}`);
    }
  } else if (journey.status === "completed" && journey.completedAt) {
    sublineParts.push(`Completed ${formatManilaDateTime(journey.completedAt)}`);
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`View approval progress for ${entityTitle || journey.entityTitle}`}
        onPress={() => setSheetOpen(true)}
        style={({ pressed }) => [
          s.card,
          compact && s.cardCompact,
          {
            backgroundColor: pressed
              ? withOpacity(palette.background, 0.95)
              : palette.surface,
            borderColor: pressed
              ? withOpacity(palette.primary, 0.45)
              : palette.border,
          },
        ]}
      >
        {/* Top Row: Eyebrow + Stage Count Pill + View steps affordance */}
        <View style={s.topRow}>
          <View style={s.eyebrowGroup}>
            <View style={s.eyebrowRow}>
              <GitBranch size={13} color={palette.primary} />
              <Text style={[s.eyebrowText, { color: palette.text }]}>
                {showFinanceRow
                  ? "APPROVAL & FINANCIAL CLEARANCE"
                  : "APPROVAL PROGRESS"}
              </Text>
            </View>
            <View
              style={[
                s.pill,
                {
                  backgroundColor: statusPill.bg,
                  borderColor: statusPill.border,
                },
              ]}
            >
              <Text style={[s.pillText, { color: statusPill.text }]}>
                {statusPill.label}
              </Text>
            </View>
            {activeStage?.sodEscalation?.triggered && (
              <View
                style={[
                  s.pill,
                  s.escalatedPill,
                  {
                    backgroundColor: palette.primarySoft,
                    borderColor: withOpacity(palette.primary, 0.35),
                  },
                ]}
              >
                <ArrowUpRight size={11} color={palette.primary} />
                <Text style={[s.pillText, { color: palette.primary }]}>
                  Escalated
                </Text>
              </View>
            )}
          </View>

          <View style={s.viewSteps}>
            <Text style={[s.viewStepsText, { color: palette.primary }]}>
              View steps
            </Text>
            <ChevronRight size={14} color={palette.primary} />
          </View>
        </View>

        {/* Hero Summary: Who Now + Who Next */}
        <View style={s.summaryBlock}>
          <View style={s.headlineRow}>
            {journey.status === "completed" ? (
              <CircleCheck
                size={15}
                color={palette.success}
                style={s.statusIcon}
              />
            ) : journey.status === "rejected" ? (
              <CircleX
                size={15}
                color={palette.danger}
                style={s.statusIcon}
              />
            ) : journey.status === "returned" ? (
              <RotateCcw
                size={15}
                color={palette.warning}
                style={s.statusIcon}
              />
            ) : (
              <Clock3
                size={15}
                color={palette.warning}
                style={s.statusIcon}
              />
            )}
            <Text style={[s.headlineText, { color: palette.text }]}>
              {headline}
            </Text>
          </View>
          {sublineParts.length > 0 && (
            <Text style={[s.sublineText, { color: palette.muted }]}>
              {sublineParts.join(" · ")}
            </Text>
          )}
        </View>

        {/* Dynamic Scalable Progress Rail (1-3 labeled chips, 4+ numbered rail) */}
        {journey.stages.length > 0 && (
          <View style={s.railSection}>
            {useCompactRail ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                accessibilityLabel={`${totalSteps} approval stages`}
                contentContainerStyle={s.compactRailContent}
              >
                {journey.stages.map((stage, idx) => {
                  const isDone =
                    stage.status === "completed" ||
                    stage.status === "escalated_skip";
                  const isActive = stage.status === "active";
                  const isError =
                    stage.status === "rejected" || stage.status === "returned";
                  return (
                    <View key={stage.nodeId} style={s.compactRailItem}>
                      <View
                        accessibilityLabel={`Stage ${stage.stepNumber}: ${stage.label}`}
                        style={[
                          s.railCircle,
                          {
                            backgroundColor: isDone
                              ? palette.success
                              : isActive
                                ? palette.warning
                                : isError
                                  ? palette.danger
                                  : palette.background,
                            borderColor: isDone
                              ? palette.success
                              : isActive
                                ? palette.warning
                                : isError
                                  ? palette.danger
                                  : palette.border,
                          },
                        ]}
                      >
                        {isDone ? (
                          <Check size={11} color={palette.onPrimary} />
                        ) : (
                          <Text
                            style={[
                              s.railNumber,
                              {
                                color:
                                  isActive
                                    ? palette.onPrimary
                                    : isError
                                      ? palette.onDanger
                                      : palette.muted,
                              },
                            ]}
                          >
                            {stage.stepNumber}
                          </Text>
                        )}
                      </View>
                      {idx < journey.stages.length - 1 && (
                        <View
                          style={[
                            s.railLine,
                            {
                              backgroundColor: isDone
                                ? palette.success
                                : palette.border,
                            },
                          ]}
                        />
                      )}
                    </View>
                  );
                })}
              </ScrollView>
            ) : (
              <View style={s.chipRail}>
                {journey.stages.map((stage, idx) => {
                  const isDone =
                    stage.status === "completed" ||
                    stage.status === "escalated_skip";
                  const isActive = stage.status === "active";
                  const isError =
                    stage.status === "rejected" || stage.status === "returned";
                  return (
                    <View key={stage.nodeId} style={s.chipStepWrap}>
                      {idx > 0 && (
                        <ChevronRight
                          size={12}
                          color={withOpacity(palette.muted, 0.7)}
                        />
                      )}
                      <View
                        style={[
                          s.stageChip,
                          {
                            backgroundColor: isDone
                              ? palette.successSoft
                              : isActive
                                ? palette.warningSoft
                                : isError
                                  ? palette.dangerSoft
                                  : palette.background,
                            borderColor: isDone
                              ? withOpacity(palette.success, 0.35)
                              : isActive
                                ? withOpacity(palette.warning, 0.45)
                                : isError
                                  ? withOpacity(palette.danger, 0.4)
                                  : palette.border,
                          },
                        ]}
                      >
                        {isDone ? (
                          <Check size={11} color={palette.success} />
                        ) : isActive ? (
                          <Clock3 size={11} color={palette.warning} />
                        ) : null}
                        <Text
                          style={[
                            s.stageChipText,
                            {
                              color: isDone
                                ? palette.success
                                : isActive
                                  ? palette.warning
                                  : isError
                                    ? palette.danger
                                    : palette.muted,
                              fontWeight: isActive ? "700" : "600",
                            },
                          ]}
                        >
                          {totalSteps > 1 ? `${stage.stepNumber}. ` : ""}
                          {stage.label}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        )}

        {/* Conditional Financial Settlement Row — ONLY when funding/petty cash exists */}
        {showFinanceRow && financialSettlement && (
          <View
            style={[
              s.financeRow,
              {
                backgroundColor:
                  financialSettlement.state === "cleared"
                    ? withOpacity(palette.successSoft, 0.75)
                    : financialSettlement.state === "changes_requested"
                      ? withOpacity(palette.dangerSoft, 0.75)
                      : withOpacity(palette.warningSoft, 0.75),
                borderColor:
                  financialSettlement.state === "cleared"
                    ? withOpacity(palette.success, 0.35)
                    : financialSettlement.state === "changes_requested"
                      ? withOpacity(palette.danger, 0.4)
                      : withOpacity(palette.warning, 0.4),
              },
            ]}
          >
            <View style={s.financeLabelRow}>
              {financialSettlement.state === "cleared" ? (
                <CircleCheck size={13} color={palette.success} />
              ) : financialSettlement.state === "changes_requested" ? (
                <CircleAlert size={13} color={palette.danger} />
              ) : (
                <Banknote size={13} color={palette.warning} />
              )}
              <Text
                style={[
                  s.financeText,
                  {
                    color:
                      financialSettlement.state === "cleared"
                        ? palette.success
                        : financialSettlement.state === "changes_requested"
                          ? palette.danger
                          : palette.warning,
                  },
                ]}
              >
                Accounting settlement
              </Text>
            </View>
            <Text
              style={[
                s.financeStateText,
                {
                  color:
                    financialSettlement.state === "cleared"
                      ? palette.success
                      : financialSettlement.state === "changes_requested"
                        ? palette.danger
                        : palette.warning,
                },
              ]}
            >
              {financialSettlement.state === "cleared"
                ? "Cleared"
                : financialSettlement.state === "pending_accounting"
                  ? "Pending Accounting"
                  : financialSettlement.state === "changes_requested"
                    ? "Corrections requested"
                    : "Submit receipts in Funding"}
            </Text>
          </View>
        )}
      </Pressable>

      <ApprovalFlowTrackerSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        entityType={entityType}
        entityId={entityId}
        entityTitle={entityTitle || journey.entityTitle}
        initialJourney={journey}
        financialSettlement={financialSettlement}
      />
    </>
  );
}

const s = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: radius.surface,
    padding: space.md,
    gap: space.sm,
  },
  cardCompact: {
    padding: 10,
  },
  topRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.xs,
  },
  eyebrowGroup: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
    flexShrink: 1,
  },
  eyebrowRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  eyebrowText: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  pill: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  escalatedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  pillText: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  viewSteps: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  viewStepsText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600",
  },
  summaryBlock: { gap: 3 },
  headlineRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
  },
  statusIcon: { marginTop: 2, flexShrink: 0 },
  headlineText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "700",
    flex: 1,
    minWidth: 0,
  },
  sublineText: {
    fontSize: 12,
    lineHeight: 17,
    paddingLeft: 21,
  },
  railSection: { marginTop: 2 },
  compactRailContent: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 2,
  },
  compactRailItem: {
    flexDirection: "row",
    alignItems: "center",
  },
  railCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  railNumber: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  railLine: {
    width: 22,
    height: 2,
    borderRadius: radius.pill,
    marginHorizontal: 4,
  },
  chipRail: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  chipStepWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: "100%",
  },
  stageChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: "100%",
  },
  stageChipText: {
    fontSize: 11.5,
    lineHeight: 16,
    flexShrink: 1,
  },
  financeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.xs,
    borderWidth: 1,
    borderRadius: radius.control,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  financeLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  financeText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600",
  },
  financeStateText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "700",
  },
});
