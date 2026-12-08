import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import ArrowUpRight from "lucide-react-native/icons/arrow-up-right";
import Banknote from "lucide-react-native/icons/banknote";
import Check from "lucide-react-native/icons/check";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import CircleAlert from "lucide-react-native/icons/circle-alert";
import CircleCheck from "lucide-react-native/icons/circle-check";
import CircleX from "lucide-react-native/icons/circle-x";
import Clock3 from "lucide-react-native/icons/clock-3";
import Flag from "lucide-react-native/icons/flag";
import RotateCcw from "lucide-react-native/icons/rotate-ccw";
import Send from "lucide-react-native/icons/send";
import {
  Button,
  ErrorState,
  Sheet,
  radius,
  space,
  withOpacity,
  type ThemeColors,
} from "../../components/ui";
import { BusyIndicator } from "../../components/ui/BusyIndicator";
import { useTheme } from "../../components/ui/Appearance";
import { Text } from "../../components/ui/Typography";
import { formatManilaDateTime } from "../../../core/web/app/shared/calendarDisplay";
import type {
  WorkflowApprovalJourney,
  WorkflowApprovalJourneyLog,
  WorkflowApprovalJourneyStage,
  WorkflowFinancialSettlementSummary,
} from "../../../core/web/app/features/workflows/types";
import { useEntityApprovalJourney } from "./useWorkflowStates";

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function logActionLabel(action: WorkflowApprovalJourneyLog["action"]): string {
  switch (action) {
    case "start":
      return "Submitted";
    case "approve":
      return "Approved";
    case "return":
      return "Returned for revision";
    case "reject":
      return "Declined";
    case "resubmit":
      return "Resubmitted";
    case "cancel":
      return "Cancelled";
    default:
      return "System update";
  }
}

function stageTone(
  stage: WorkflowApprovalJourneyStage,
  isNextUp: boolean,
  palette: ThemeColors,
) {
  if (stage.status === "completed") {
    return {
      cardBg: withOpacity(palette.successSoft, 0.72),
      cardBorder: withOpacity(palette.success, 0.35),
      dotBg: palette.success,
      dotBorder: palette.success,
      dotText: palette.onPrimary,
      pillBg: palette.successSoft,
      pillBorder: withOpacity(palette.success, 0.35),
      pillText: palette.success,
      pillLabel: "Approved",
    };
  }
  if (stage.status === "escalated_skip") {
    return {
      cardBg: withOpacity(palette.primarySoft, 0.65),
      cardBorder: withOpacity(palette.primary, 0.35),
      dotBg: palette.primary,
      dotBorder: palette.primary,
      dotText: palette.onPrimary,
      pillBg: palette.primarySoft,
      pillBorder: withOpacity(palette.primary, 0.35),
      pillText: palette.primary,
      pillLabel: stage.sodEscalation?.deduped
        ? "Auto-satisfied"
        : "Auto-escalated",
    };
  }
  if (stage.status === "active") {
    return {
      cardBg: withOpacity(palette.warningSoft, 0.75),
      cardBorder: withOpacity(palette.warning, 0.45),
      dotBg: palette.warning,
      dotBorder: palette.warning,
      dotText: palette.onPrimary,
      pillBg: palette.warningSoft,
      pillBorder: withOpacity(palette.warning, 0.45),
      pillText: palette.warning,
      pillLabel: "Waiting now",
    };
  }
  if (stage.status === "returned") {
    return {
      cardBg: withOpacity(palette.warningSoft, 0.8),
      cardBorder: withOpacity(palette.warning, 0.5),
      dotBg: palette.warning,
      dotBorder: palette.warning,
      dotText: palette.onPrimary,
      pillBg: palette.warningSoft,
      pillBorder: withOpacity(palette.warning, 0.45),
      pillText: palette.warning,
      pillLabel: "Returned",
    };
  }
  if (stage.status === "rejected") {
    return {
      cardBg: withOpacity(palette.dangerSoft, 0.8),
      cardBorder: withOpacity(palette.danger, 0.45),
      dotBg: palette.danger,
      dotBorder: palette.danger,
      dotText: palette.onDanger,
      pillBg: palette.dangerSoft,
      pillBorder: withOpacity(palette.danger, 0.45),
      pillText: palette.danger,
      pillLabel: "Declined",
    };
  }
  return {
    cardBg: isNextUp
      ? withOpacity(palette.background, 0.9)
      : palette.surface,
    cardBorder: isNextUp
      ? withOpacity(palette.muted, 0.45)
      : palette.border,
    dotBg: isNextUp ? palette.surface : palette.background,
    dotBorder: isNextUp ? palette.muted : palette.border,
    dotText: isNextUp ? palette.text : palette.muted,
    pillBg: isNextUp ? palette.surface : palette.background,
    pillBorder: palette.border,
    pillText: isNextUp ? palette.text : palette.muted,
    pillLabel: isNextUp ? "Up next" : "Queued",
  };
}

export interface ApprovalFlowTrackerSheetProps {
  open: boolean;
  onClose: () => void;
  entityType: string;
  entityId: string;
  entityTitle?: string;
  /** Optional already-loaded journey to render instantaneously while refreshing. */
  initialJourney?: WorkflowApprovalJourney | null;
  /** Optional financial settlement summary — rendered ONLY when hasFinancialActivity is true. */
  financialSettlement?: WorkflowFinancialSettlementSummary | null;
}

/**
 * Strictly read-only native bottom sheet displaying the full multi-stage approval
 * timeline, quorum progress, SoD auto-escalation notes, conditional Accounting
 * settlement status, and chronological approval activity log.
 */
export function ApprovalFlowTrackerSheet({
  open,
  onClose,
  entityType,
  entityId,
  entityTitle,
  initialJourney = null,
  financialSettlement = null,
}: ApprovalFlowTrackerSheetProps) {
  const palette = useTheme();
  const [showHistory, setShowHistory] = useState(false);

  const { journey, loading, error, refresh } = useEntityApprovalJourney(
    entityType,
    entityId,
    open,
    initialJourney,
  );

  const progressPct = useMemo(() => {
    if (!journey || journey.totalSteps <= 0) return 0;
    if (journey.status === "completed") return 100;
    return Math.min(
      100,
      Math.round((journey.completedSteps / journey.totalSteps) * 100),
    );
  }, [journey]);

  const nextUpcomingStepNumber = useMemo(() => {
    if (!journey || journey.status !== "in_progress") return null;
    const nextStage = journey.stages.find((stage) => stage.status === "upcoming");
    return nextStage ? nextStage.stepNumber : null;
  }, [journey]);

  const hasPastRounds = useMemo(() => {
    if (!journey) return false;
    return journey.logs.some(
      (entry) => entry.action === "return" || entry.action === "resubmit",
    );
  }, [journey]);

  const showFinanceSection = Boolean(
    financialSettlement &&
      financialSettlement.hasFinancialActivity &&
      financialSettlement.state !== "not_applicable",
  );

  const sheetSubtitle = journey
    ? `${entityTitle || journey.entityTitle} · ${journey.workflowName} v${journey.versionNumber}`
    : entityTitle || "Approval flow steps";

  const progressBarColor =
    journey?.status === "rejected"
      ? palette.danger
      : journey?.status === "returned"
        ? palette.warning
        : journey?.status === "completed"
          ? palette.success
          : palette.primary;

  const financeTone = useMemo(() => {
    if (!financialSettlement) return null;
    if (financialSettlement.state === "cleared") {
      return {
        dotBg: palette.success,
        dotIcon: palette.onPrimary,
        cardBg: withOpacity(palette.successSoft, 0.72),
        cardBorder: withOpacity(palette.success, 0.35),
        pillBg: palette.successSoft,
        pillBorder: withOpacity(palette.success, 0.35),
        pillText: palette.success,
        label: "Cleared",
      };
    }
    if (financialSettlement.state === "changes_requested") {
      return {
        dotBg: palette.danger,
        dotIcon: palette.onDanger,
        cardBg: withOpacity(palette.dangerSoft, 0.75),
        cardBorder: withOpacity(palette.danger, 0.4),
        pillBg: palette.dangerSoft,
        pillBorder: withOpacity(palette.danger, 0.4),
        pillText: palette.danger,
        label: "Corrections requested",
      };
    }
    return {
      dotBg: palette.warning,
      dotIcon: palette.onPrimary,
      cardBg: withOpacity(palette.warningSoft, 0.75),
      cardBorder: withOpacity(palette.warning, 0.4),
      pillBg: palette.warningSoft,
      pillBorder: withOpacity(palette.warning, 0.4),
      pillText: palette.warning,
      label:
        financialSettlement.state === "pending_accounting"
          ? "Pending Accounting"
          : "Receipts required",
    };
  }, [financialSettlement, palette]);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Approval progress"
      description={sheetSubtitle}
      footer={
        <View style={s.footerRow}>
          <Text style={[s.footerHint, { color: palette.muted }]}>
            Read-only tracker · updates live when stages are decided
          </Text>
          <Button variant="outline" compact onPress={onClose}>
            Close
          </Button>
        </View>
      }
    >
      <View style={s.content}>
        {loading && !journey ? (
          <View style={s.loadingRow}>
            <BusyIndicator size={16} color={palette.primary} />
            <Text style={[s.mutedBody, { color: palette.muted }]}>
              Loading approval flow steps…
            </Text>
          </View>
        ) : error && !journey ? (
          <ErrorState error={error} retry={() => void refresh()} />
        ) : !journey ? (
          <View
            style={[
              s.emptyBox,
              {
                borderColor: palette.border,
                backgroundColor: palette.background,
              },
            ]}
          >
            <Text style={[s.emptyText, { color: palette.muted }]}>
              No multi-stage approval instance is recorded for this item yet.
            </Text>
          </View>
        ) : (
          <>
            {/* Compact progress header */}
            <View
              style={[
                s.progressCard,
                {
                  borderColor: palette.border,
                  backgroundColor: palette.background,
                },
              ]}
            >
              <View style={s.progressHeader}>
                <Text
                  style={[s.progressTitle, { color: palette.text }]}
                >
                  {journey.status === "completed"
                    ? `All ${journey.totalSteps} ${journey.totalSteps === 1 ? "stage" : "stages"} approved`
                    : journey.status === "cancelled"
                      ? "Approval flow cancelled"
                      : journey.status === "rejected"
                      ? "Declined during approval"
                      : journey.status === "returned"
                        ? "Returned to submitter for revision"
                        : journey.currentStepIndex
                          ? `Stage ${journey.currentStepIndex} of ${journey.totalSteps} in progress`
                          : `${journey.completedSteps} of ${journey.totalSteps} stages completed`}
                </Text>
                <Text style={[s.progressCount, { color: palette.primary }]}>
                  {journey.completedSteps}/{journey.totalSteps} done
                </Text>
              </View>
              <View
                accessibilityRole="progressbar"
                accessibilityLabel={`Approval progress: ${progressPct}%`}
                accessibilityValue={{ min: 0, max: 100, now: progressPct }}
                style={[
                  s.progressTrack,
                  { backgroundColor: withOpacity(palette.border, 0.85) },
                ]}
              >
                <View
                  style={[
                    s.progressFill,
                    {
                      backgroundColor: progressBarColor,
                      width: `${Math.max(progressPct, journey.status === "in_progress" ? 8 : 0)}%`,
                    },
                  ]}
                />
              </View>
            </View>

            {/* Vertical connected approval timeline (scales 1..N) */}
            <View
              accessibilityLabel="Approval stages"
              style={s.timeline}
            >
              {/* Start / Submission row */}
              <View style={s.timelineRow}>
                <View style={s.railColumn}>
                  <View
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    style={[
                      s.nodeDot,
                      {
                        backgroundColor: palette.success,
                        borderColor: palette.success,
                      },
                    ]}
                  >
                    <Send size={11} color={palette.onPrimary} />
                  </View>
                  <View
                    style={[s.connector, { backgroundColor: palette.border }]}
                  />
                </View>
                <View
                  style={[
                    s.metaCard,
                    {
                      borderColor: palette.border,
                      backgroundColor: palette.background,
                    },
                  ]}
                >
                  <View style={s.rowBetween}>
                    <Text style={[s.cardTitle, { color: palette.text }]}>
                      {journey.startLabel}
                    </Text>
                    {Boolean(journey.startedAt) && (
                      <Text style={[s.timestamp, { color: palette.muted }]}>
                        {formatManilaDateTime(journey.startedAt)}
                      </Text>
                    )}
                  </View>
                  <Text style={[s.cardSubtitle, { color: palette.muted }]}>
                    Submitted by{" "}
                    <Text style={[s.strongText, { color: palette.text }]}>
                      {journey.requesterName}
                    </Text>
                  </Text>
                </View>
              </View>

              {/* Dynamic Approval Stages 1..N */}
              {journey.stages.map((stage) => {
                const isNextUp = stage.stepNumber === nextUpcomingStepNumber;
                const tone = stageTone(stage, isNextUp, palette);
                const showQuorum =
                  stage.approvalPolicy === "all_in_scope" &&
                  stage.approvalsRequired > 1;

                return (
                  <View key={stage.nodeId} style={s.timelineRow}>
                    <View style={s.railColumn}>
                      <View
                        accessibilityElementsHidden
                        importantForAccessibility="no-hide-descendants"
                        style={[
                          s.nodeDot,
                          {
                            backgroundColor: tone.dotBg,
                            borderColor: tone.dotBorder,
                          },
                        ]}
                      >
                        {stage.status === "completed" ||
                        stage.status === "escalated_skip" ? (
                          <Check size={12} color={tone.dotText} />
                        ) : stage.status === "rejected" ? (
                          <CircleX size={12} color={tone.dotText} />
                        ) : stage.status === "returned" ? (
                          <RotateCcw size={11} color={tone.dotText} />
                        ) : stage.status === "active" ? (
                          <Clock3 size={12} color={tone.dotText} />
                        ) : (
                          <Text
                            style={[s.dotNumber, { color: tone.dotText }]}
                          >
                            {stage.stepNumber}
                          </Text>
                        )}
                      </View>
                      <View
                        style={[
                          s.connector,
                          { backgroundColor: palette.border },
                        ]}
                      />
                    </View>

                    <View
                      style={[
                        s.stageCard,
                        {
                          borderColor: tone.cardBorder,
                          backgroundColor: tone.cardBg,
                        },
                      ]}
                    >
                      <View style={s.stageTopRow}>
                        <View style={s.stageTitleBlock}>
                          <View style={s.pillWrap}>
                            <Text
                              style={[s.stageTitle, { color: palette.text }]}
                            >
                              {stage.stepNumber}. {stage.label}
                            </Text>
                            <View
                              style={[
                                s.pill,
                                {
                                  backgroundColor: tone.pillBg,
                                  borderColor: tone.pillBorder,
                                },
                              ]}
                            >
                              <Text
                                style={[s.pillText, { color: tone.pillText }]}
                              >
                                {tone.pillLabel}
                              </Text>
                            </View>
                            {showQuorum && stage.status === "active" && (
                              <View
                                style={[
                                  s.pill,
                                  {
                                    backgroundColor: palette.blueSoft,
                                    borderColor: withOpacity(palette.blue, 0.35),
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    s.pillText,
                                    s.tabular,
                                    { color: palette.blue },
                                  ]}
                                >
                                  {stage.approvalsRecorded}/
                                  {stage.approvalsRequired} approved
                                </Text>
                              </View>
                            )}
                          </View>

                          <View style={s.metaWrap}>
                            <Text
                              style={[s.metaText, { color: palette.muted }]}
                            >
                              {stage.targetRoleLabel ||
                                stage.targetRoleKey ||
                                "Approver"}
                            </Text>
                            {stage.approvalPolicy === "all_in_scope" && (
                              <Text
                                style={[s.metaText, { color: palette.muted }]}
                              >
                                · All required
                              </Text>
                            )}
                            {stage.dueAt && stage.status === "active" ? (
                              <Text
                                style={[
                                  s.metaText,
                                  s.tabular,
                                  {
                                    color: palette.warning,
                                    fontWeight: "600",
                                  },
                                ]}
                              >
                                · Due {formatManilaDateTime(stage.dueAt)}
                              </Text>
                            ) : stage.slaHours ? (
                              <Text
                                style={[
                                  s.metaText,
                                  s.tabular,
                                  { color: palette.muted },
                                ]}
                              >
                                · {stage.slaHours}h SLA
                              </Text>
                            ) : null}
                          </View>
                        </View>

                        {Boolean(stage.decision?.actedAt) && (
                          <Text style={[s.timestamp, { color: palette.muted }]}>
                            {formatManilaDateTime(stage.decision!.actedAt)}
                          </Text>
                        )}
                      </View>

                      {/* SoD Auto-Escalation / Dedup Callout */}
                      {stage.sodEscalation?.triggered && (
                        <View
                          style={[
                            s.sodBanner,
                            {
                              backgroundColor: palette.primarySoft,
                              borderColor: withOpacity(palette.primary, 0.35),
                            },
                          ]}
                        >
                          <ArrowUpRight
                            size={13}
                            color={palette.primary}
                            style={s.sodIcon}
                          />
                          <Text
                            style={[s.sodText, { color: palette.primary }]}
                          >
                            {stage.sodEscalation.deduped
                              ? stage.sodEscalation.note ||
                                "Auto-satisfied via earlier SoD escalation."
                              : stage.sodEscalation.fromRoleLabel &&
                                  stage.sodEscalation.toRoleLabel
                                ? `${stage.sodEscalation.mode === "auto" ? "Auto-escalated" : "Escalated"}: ${stage.sodEscalation.fromRoleLabel} → ${stage.sodEscalation.toRoleLabel} (Separation of Duties)`
                                : stage.sodEscalation.note ||
                                  "Escalated for Separation of Duties"}
                          </Text>
                        </View>
                      )}

                      {/* Completed / Returned / Rejected Decision Record */}
                      {stage.decision ? (
                        <View style={s.decisionBlock}>
                          <Text
                            style={[s.decisionText, { color: palette.text }]}
                          >
                            {stage.decision.action === "approve"
                              ? "Approved by "
                              : stage.decision.action === "return"
                                ? "Returned by "
                                : "Declined by "}
                            <Text style={[s.strongText, { color: palette.text }]}>
                              {stage.decision.actorName}
                            </Text>
                            {stage.decision.actorRoleLabel
                              ? ` (${stage.decision.actorRoleLabel})`
                              : ""}
                          </Text>
                          {Boolean(stage.decision.remarks) && (
                            <View
                              style={[
                                s.remarksBox,
                                {
                                  borderColor: palette.border,
                                  backgroundColor: palette.surface,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  s.remarksText,
                                  { color: palette.text },
                                ]}
                              >
                                “{stage.decision.remarks}”
                              </Text>
                            </View>
                          )}
                        </View>
                      ) : stage.status !== "escalated_skip" ? (
                        /* Real Approver People Chips for Active & Upcoming Stages */
                        <View style={s.assigneeSection}>
                          <Text
                            style={[s.assigneeLabel, { color: palette.muted }]}
                          >
                            {stage.status === "active"
                              ? "WAITING ON"
                              : isNextUp
                                ? "NEXT APPROVER"
                                : "ASSIGNED APPROVER"}
                          </Text>
                          {stage.assignees.length > 0 ? (
                            <View style={s.chipWrap}>
                              {stage.assignees.map((person) => (
                                <View
                                  key={person.userId}
                                  style={[
                                    s.personChip,
                                    {
                                      backgroundColor: person.hasApproved
                                        ? palette.successSoft
                                        : palette.surface,
                                      borderColor: person.hasApproved
                                        ? withOpacity(palette.success, 0.4)
                                        : stage.status === "active"
                                          ? withOpacity(palette.warning, 0.45)
                                          : palette.border,
                                    },
                                  ]}
                                >
                                  <View
                                    accessibilityElementsHidden
                                    importantForAccessibility="no-hide-descendants"
                                    style={[
                                      s.personAvatar,
                                      {
                                        backgroundColor: person.hasApproved
                                          ? palette.success
                                          : stage.status === "active"
                                            ? palette.primary
                                            : palette.background,
                                      },
                                    ]}
                                  >
                                    {person.hasApproved ? (
                                      <Check
                                        size={10}
                                        color={palette.onPrimary}
                                      />
                                    ) : (
                                      <Text
                                        style={[
                                          s.personInitials,
                                          {
                                            color:
                                              stage.status === "active"
                                                ? palette.onPrimary
                                                : palette.muted,
                                          },
                                        ]}
                                      >
                                        {initialsOf(person.fullName)}
                                      </Text>
                                    )}
                                  </View>
                                  <Text
                                    style={[
                                      s.personName,
                                      {
                                        color: person.hasApproved
                                          ? palette.success
                                          : palette.text,
                                      },
                                    ]}
                                  >
                                    {person.fullName}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          ) : (
                            <Text
                              style={[s.metaText, { color: palette.muted }]}
                            >
                              {stage.targetRoleLabel || "Assigned at runtime"}
                            </Text>
                          )}
                        </View>
                      ) : null}
                    </View>
                  </View>
                );
              })}

              {/* Conditional Financial Settlement Section (ONLY when funding/petty cash exists) */}
              {showFinanceSection && financialSettlement && financeTone && (
                <View style={s.timelineRow}>
                  <View style={s.railColumn}>
                    <View
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                      style={[
                        s.nodeDot,
                        {
                          backgroundColor: financeTone.dotBg,
                          borderColor: financeTone.dotBg,
                        },
                      ]}
                    >
                      {financialSettlement.state === "changes_requested" ? (
                        <CircleAlert size={12} color={financeTone.dotIcon} />
                      ) : (
                        <Banknote size={12} color={financeTone.dotIcon} />
                      )}
                    </View>
                    <View
                      style={[s.connector, { backgroundColor: palette.border }]}
                    />
                  </View>
                  <View
                    style={[
                      s.stageCard,
                      {
                        borderColor: financeTone.cardBorder,
                        backgroundColor: financeTone.cardBg,
                      },
                    ]}
                  >
                    <View style={s.rowBetween}>
                      <Text style={[s.stageTitle, { color: palette.text }]}>
                        Accounting settlement
                      </Text>
                      <View
                        style={[
                          s.pill,
                          {
                            backgroundColor: financeTone.pillBg,
                            borderColor: financeTone.pillBorder,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            s.pillText,
                            { color: financeTone.pillText },
                          ]}
                        >
                          {financeTone.label}
                        </Text>
                      </View>
                    </View>
                    {Boolean(financialSettlement.message) && (
                      <Text
                        style={[
                          s.decisionText,
                          { color: palette.text, marginTop: 4 },
                        ]}
                      >
                        {financialSettlement.message}
                      </Text>
                    )}
                  </View>
                </View>
              )}

              {/* Final Outcome Row */}
              <View style={s.timelineRow}>
                <View style={s.railColumn}>
                  <View
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    style={[
                      s.nodeDot,
                      {
                        backgroundColor:
                          journey.status === "completed"
                            ? palette.success
                            : journey.status === "rejected"
                              ? palette.danger
                              : palette.background,
                        borderColor:
                          journey.status === "completed"
                            ? palette.success
                            : journey.status === "rejected"
                              ? palette.danger
                              : palette.border,
                      },
                    ]}
                  >
                    {journey.status === "completed" ? (
                      <CircleCheck size={12} color={palette.onPrimary} />
                    ) : journey.status === "rejected" ? (
                      <CircleX size={12} color={palette.onDanger} />
                    ) : (
                      <Flag size={11} color={palette.muted} />
                    )}
                  </View>
                </View>
                <View
                  style={[
                    s.outcomeCard,
                    {
                      borderColor: palette.border,
                      backgroundColor: palette.background,
                    },
                  ]}
                >
                  <View style={s.rowBetween}>
                    <Text style={[s.cardTitle, { color: palette.text }]}>
                      {journey.terminalLabel}
                    </Text>
                    {Boolean(journey.completedAt) && (
                      <Text style={[s.timestamp, { color: palette.muted }]}>
                        {formatManilaDateTime(journey.completedAt)}
                      </Text>
                    )}
                  </View>
                  <Text style={[s.cardSubtitle, { color: palette.muted }]}>
                    {journey.status === "completed"
                      ? "Final outcome reached."
                      : journey.status === "cancelled"
                        ? "Flow was cancelled before completion."
                        : journey.status === "rejected"
                        ? "Flow ended without approval."
                        : "Final outcome once all approval stages are complete."}
                  </Text>
                </View>
              </View>
            </View>

            {/* Collapsible Previous Rounds / Audit Log */}
            {(hasPastRounds || journey.logs.length > 1) && (
              <View
                style={[
                  s.historyCard,
                  {
                    borderColor: palette.border,
                    backgroundColor: palette.surface,
                  },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showHistory }}
                  onPress={() => setShowHistory((prev) => !prev)}
                  style={({ pressed }) => [
                    s.historyToggle,
                    pressed && { backgroundColor: palette.background },
                  ]}
                >
                  <Text style={[s.historyTitle, { color: palette.text }]}>
                    Approval activity log ({journey.logs.length})
                  </Text>
                  <View
                    style={{
                      transform: [{ rotate: showHistory ? "180deg" : "0deg" }],
                    }}
                  >
                    <ChevronDown size={16} color={palette.muted} />
                  </View>
                </Pressable>
                {showHistory && (
                  <View
                    style={[
                      s.historyList,
                      { borderTopColor: palette.border },
                    ]}
                  >
                    {journey.logs.map((entry, idx) => (
                      <View
                        key={entry.id || `${entry.nodeId}-${idx}`}
                        style={[
                          s.historyRow,
                          idx > 0 && {
                            borderTopWidth: StyleSheet.hairlineWidth,
                            borderTopColor: palette.border,
                          },
                        ]}
                      >
                        <Text
                          style={[s.historyEntryText, { color: palette.text }]}
                        >
                          <Text style={[s.strongText, { color: palette.text }]}>
                            {logActionLabel(entry.action)}
                          </Text>
                          <Text style={{ color: palette.muted }}>
                            {" "}
                            · {entry.nodeLabel}
                          </Text>
                          {Boolean(entry.actorName) && (
                            <Text style={{ color: palette.muted }}>
                              {" "}
                              by {entry.actorName}
                              {entry.actorRoleLabel
                                ? ` (${entry.actorRoleLabel})`
                                : ""}
                            </Text>
                          )}
                          {Boolean(entry.remarks) && (
                            <Text style={{ color: palette.text }}>
                              {" "}
                              — “{entry.remarks}”
                            </Text>
                          )}
                        </Text>
                        {Boolean(entry.actedAt) && (
                          <Text
                            style={[s.timestamp, { color: palette.muted }]}
                          >
                            {formatManilaDateTime(entry.actedAt)}
                          </Text>
                        )}
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )}
          </>
        )}
      </View>
    </Sheet>
  );
}

const s = StyleSheet.create({
  content: { gap: space.md },
  footerRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
  },
  footerHint: {
    fontSize: 12,
    lineHeight: 17,
    flexShrink: 1,
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    paddingVertical: space.xl,
  },
  mutedBody: { fontSize: 13, lineHeight: 19 },
  emptyBox: {
    borderWidth: 1,
    borderRadius: radius.surface,
    paddingHorizontal: space.md,
    paddingVertical: space.lg,
  },
  emptyText: { fontSize: 13, lineHeight: 19, textAlign: "center" },
  progressCard: {
    borderWidth: 1,
    borderRadius: radius.surface,
    padding: space.md,
    gap: space.sm,
  },
  progressHeader: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.xs,
  },
  progressTitle: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: "600",
    flexShrink: 1,
  },
  progressCount: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  progressTrack: {
    height: 6,
    borderRadius: radius.pill,
    overflow: "hidden",
    width: "100%",
  },
  progressFill: {
    height: "100%",
    borderRadius: radius.pill,
  },
  timeline: { gap: space.sm },
  timelineRow: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: space.sm,
  },
  railColumn: {
    width: 24,
    alignItems: "center",
    flexShrink: 0,
  },
  nodeDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  dotNumber: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  connector: {
    width: 1.5,
    flex: 1,
    minHeight: 10,
    marginTop: 4,
  },
  metaCard: {
    flex: 1,
    minWidth: 0,
    borderWidth: 1,
    borderRadius: radius.surface,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    gap: 2,
  },
  outcomeCard: {
    flex: 1,
    minWidth: 0,
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: radius.surface,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    gap: 2,
  },
  stageCard: {
    flex: 1,
    minWidth: 0,
    borderWidth: 1,
    borderRadius: radius.surface,
    paddingHorizontal: space.md,
    paddingVertical: 10,
    gap: space.xs,
  },
  rowBetween: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.xs,
  },
  stageTopRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: space.xs,
  },
  stageTitleBlock: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  pillWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  cardTitle: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: "600",
    flexShrink: 1,
  },
  stageTitle: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "700",
    flexShrink: 1,
  },
  cardSubtitle: { fontSize: 12, lineHeight: 17 },
  strongText: { fontWeight: "600" },
  timestamp: {
    fontSize: 11,
    lineHeight: 16,
    fontVariant: ["tabular-nums"],
  },
  pill: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  pillText: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "600",
  },
  tabular: { fontVariant: ["tabular-nums"] },
  metaWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  metaText: {
    fontSize: 12,
    lineHeight: 17,
  },
  sodBanner: {
    marginTop: 4,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    borderWidth: 1,
    borderRadius: radius.control,
    paddingHorizontal: space.sm,
    paddingVertical: 6,
  },
  sodIcon: { marginTop: 2, flexShrink: 0 },
  sodText: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "600",
    flex: 1,
    minWidth: 0,
  },
  decisionBlock: { marginTop: 4, gap: 6 },
  decisionText: { fontSize: 12.5, lineHeight: 18 },
  remarksBox: {
    borderWidth: 1,
    borderRadius: radius.control,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  remarksText: {
    fontSize: 12.5,
    lineHeight: 18,
    fontStyle: "italic",
  },
  assigneeSection: { marginTop: 4, gap: 6 },
  assigneeLabel: {
    fontSize: 10.5,
    lineHeight: 14,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  chipWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  personChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingLeft: 4,
    paddingRight: 10,
    paddingVertical: 3,
    maxWidth: "100%",
  },
  personAvatar: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  personInitials: {
    fontSize: 9,
    lineHeight: 12,
    fontWeight: "700",
  },
  personName: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600",
    flexShrink: 1,
  },
  historyCard: {
    borderWidth: 1,
    borderRadius: radius.surface,
    overflow: "hidden",
  },
  historyToggle: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    gap: space.sm,
  },
  historyTitle: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "600",
    flexShrink: 1,
  },
  historyList: {
    borderTopWidth: 1,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
  },
  historyRow: {
    paddingVertical: space.sm,
    gap: 2,
  },
  historyEntryText: {
    fontSize: 12.5,
    lineHeight: 18,
  },
});
