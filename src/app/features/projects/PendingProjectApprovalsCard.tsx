import { useMemo, useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import Calendar from "lucide-react-native/icons/calendar";
import Check from "lucide-react-native/icons/check";
import Clock3 from "lucide-react-native/icons/clock-3";
import ExternalLink from "lucide-react-native/icons/external-link";
import FolderKanban from "lucide-react-native/icons/folder-kanban";
import ListChecks from "lucide-react-native/icons/list-checks";
import RotateCcw from "lucide-react-native/icons/rotate-ccw";
import ShieldCheck from "lucide-react-native/icons/shield-check";
import UserCheck from "lucide-react-native/icons/user-check";
import Users from "lucide-react-native/icons/users";
import X from "lucide-react-native/icons/x";
import {
  Button,
  Card,
  ErrorState,
  Field,
  Loading,
  Notice,
  Sheet,
  withOpacity,
} from "../../components/ui";
import { useAppearance, useTheme } from "../../components/ui/Appearance";
import { useToast } from "../../components/ui/Toast";
import { Text } from "../../components/ui/Typography";
import { useAction } from "../../shared/useAction";
import { PublicMessageError } from "../../shared/userMessages";
import { useAuth } from "../authentication";
import { isAdminRole } from "../../../core/web/app/shared/roles";
import {
  formatManilaDate,
  formatManilaDateTime,
} from "../../../core/web/app/shared/calendarDisplay";
import {
  decideNonHeadProjectApproval,
  type PendingNonHeadProjectApproval,
} from "../../../core/web/app/features/projects/services/projectLifecycleService";
import { advanceWorkflowToken } from "../../../core/web/app/features/workflows/services/workflowService";
import {
  getWorkflowEntityCapabilities,
  type WorkflowActiveEntityState,
} from "../../../core/web/app/features/workflows/types";
import {
  ApprovalStageBadgeButton,
  broadcastWorkflowDomainRefresh,
  useWorkflowStates,
} from "../workflows";
import { nativeWindow } from "../../../platform/webRuntime";

const MAX_APPROVAL_FEEDBACK = 2000;

function computeInclusiveDays(
  startDate: string | null,
  targetDate: string | null,
): number | null {
  if (!startDate || !targetDate) return null;
  const startMs = Date.parse(`${startDate.slice(0, 10)}T00:00:00+08:00`);
  const endMs = Date.parse(`${targetDate.slice(0, 10)}T00:00:00+08:00`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return null;
  }
  return Math.round((endMs - startMs) / 86_400_000) + 1;
}

export interface PendingProjectApprovalsCardProps {
  items: PendingNonHeadProjectApproval[];
  loading?: boolean;
  error?: unknown;
  onRetry?: () => Promise<void> | void;
  onChanged: () => Promise<unknown> | void;
  onOpenProject: (projectId: string, title: string) => void;
  focusProjectId?: string;
}

export function PendingProjectApprovalsCard({
  items,
  loading = false,
  error,
  onRetry,
  onChanged,
  onOpenProject,
  focusProjectId,
}: PendingProjectApprovalsCardProps) {
  const { profile } = useAuth();
  const palette = useTheme();
  const { isDark } = useAppearance();
  const { toast } = useToast();
  const action = useAction();
  const { fontScale, width } = useWindowDimensions();
  const stackMeta = fontScale > 1.35 || width < 340;
  const insetBg = isDark ? withOpacity(palette.background, 0.72) : "#f7f9fd";

  const actorId = profile?.id || "";
  const isAdmin = isAdminRole(profile?.role);
  const wfCaps = getWorkflowEntityCapabilities("project_opening");

  const projectIds = useMemo(
    () => items.map((entry) => entry.projectId),
    [items],
  );
  const wfStates = useWorkflowStates(
    "project_opening",
    projectIds,
    items.length > 0,
  );

  const [decisionTarget, setDecisionTarget] = useState<{
    item: PendingNonHeadProjectApproval;
    mode: "approve" | "return" | "reject";
    wf: WorkflowActiveEntityState | null;
  } | null>(null);
  const [feedback, setFeedback] = useState("");
  const [feedbackError, setFeedbackError] = useState<string | undefined>();

  if (!loading && !error && items.length === 0) {
    return null;
  }

  const closeSheet = () => {
    if (action.busy) return;
    action.clear();
    setDecisionTarget(null);
    setFeedback("");
    setFeedbackError(undefined);
  };

  const openDecision = (
    item: PendingNonHeadProjectApproval,
    mode: "approve" | "return" | "reject",
    wf: WorkflowActiveEntityState | null,
  ) => {
    action.clear();
    setFeedback("");
    setFeedbackError(undefined);
    setDecisionTarget({ item, mode, wf });
  };

  const submitDecision = () => {
    if (!decisionTarget || action.busy) return;
    const { item, mode, wf } = decisionTarget;
    const trimmed = feedback.trim();
    if ((mode === "return" || mode === "reject") && !trimmed) {
      setFeedbackError("Add a short note before sending back or rejecting.");
      return;
    }

    setFeedbackError(undefined);
    void action.run(async () => {
      if (isAdmin) {
        throw new PublicMessageError(
          "You don't have access to do this. Refresh the page or contact your Office Head.",
        );
      }
      const hasToken = Boolean(
        wf && wf.instanceStatus === "in_progress" && wf.canAct && wf.tokenId,
      );
      if (hasToken && wf?.tokenId) {
        const result = await advanceWorkflowToken(wf.tokenId, mode, trimmed);
        broadcastWorkflowDomainRefresh();
        nativeWindow.dispatchEvent({ type: "eflow:project-setup" });
        toast(
          mode === "approve"
            ? result.status === "completed"
              ? `Approved "${item.title}". Status is now Waiting for activation.`
              : `Stage approved for "${item.title}" — forwarded to next approver.`
            : mode === "return"
              ? `Returned "${item.title}" for revisions.`
              : `Declined "${item.title}".`,
          mode === "approve" ? "success" : "info",
        );
      } else {
        if (mode === "reject") {
          throw new PublicMessageError(
            "Declining requires an active project approval stage.",
          );
        }
        const res = await decideNonHeadProjectApproval(
          item.projectId,
          mode === "approve",
          trimmed,
        );
        broadcastWorkflowDomainRefresh();
        toast(
          mode === "approve"
            ? res?.projectApprovalStatus === "pending_head"
              ? `Stage approved for "${item.title}" — forwarded to next approver.`
              : `Approved "${item.title}". Status is now Waiting for activation.`
            : `Returned "${item.title}" for revisions.`,
          mode === "approve" ? "success" : "info",
        );
      }
      setDecisionTarget(null);
      setFeedback("");
      await Promise.all([
        Promise.resolve(onChanged()),
        wfStates.refresh(),
      ]);
    });
  };

  return (
    <>
      <Card
        title="Pending project approvals"
        icon={<ShieldCheck size={16} color={palette.primary} />}
        badge={`${items.length} pending`}
      >
        <Text style={[s.subtitle, { color: palette.mutedLabel }]}>
          Review project details, assigned lead, schedule, and planned tasks
          before approving non-Head projects for activation.
        </Text>

        {Boolean(error) && (
          <ErrorState
            error={error}
            retry={onRetry ? () => void onRetry() : undefined}
          />
        )}

        {loading && items.length === 0 ? (
          <Loading label="Checking pending project approvals" layout="summary" />
        ) : (
          <View style={s.list}>
            {items.map((item) => {
              const wf = wfStates.states[item.projectId] ?? null;
              const hasActiveWf = Boolean(
                wf && wf.instanceStatus === "in_progress",
              );
              const isRequester = Boolean(
                actorId && item.requestedBy && item.requestedBy === actorId,
              );
              const canActOnWf = Boolean(
                hasActiveWf &&
                  !isAdmin &&
                  !isRequester &&
                  wf?.canAct &&
                  wf?.tokenId,
              );
              const waitingOnOtherStage = Boolean(hasActiveWf && !canActOnWf);
              const canDecideLegacy = Boolean(
                !hasActiveWf && !wfStates.loading && !isAdmin && !isRequester,
              );
              const canApprove = canActOnWf || canDecideLegacy;
              const canReturn =
                (canActOnWf && Boolean(wf?.canReturn)) || canDecideLegacy;
              const canReject = Boolean(
                canActOnWf && wf?.canReject && wfCaps.allowRejection,
              );
              const showQuorum = Boolean(
                hasActiveWf &&
                  wf &&
                  wf.approvalPolicy === "all_in_scope" &&
                  wf.approvalsRequired > 1,
              );
              const dueLabel =
                hasActiveWf && wf?.dueAt
                  ? formatManilaDateTime(wf.dueAt, "")
                  : "";
              const submittedAt = item.requestedAt || item.createdAt;
              const days = computeInclusiveDays(
                item.startDate,
                item.targetDate,
              );
              const taskCount =
                typeof item.taskCount === "number"
                  ? item.taskCount
                  : (item.tasksPreview?.length ?? 0);
              const memberCount =
                typeof item.memberCount === "number" ? item.memberCount : 0;
              const previewTasks = Array.isArray(item.tasksPreview)
                ? item.tasksPreview
                : [];
              const remainingTasks = Math.max(
                0,
                taskCount - previewTasks.length,
              );
              const isFocused = Boolean(
                focusProjectId && focusProjectId === item.projectId,
              );

              return (
                <View
                  key={item.projectId}
                  style={[
                    s.projectBox,
                    {
                      backgroundColor: insetBg,
                      borderColor: isFocused ? palette.primary : palette.border,
                      borderWidth: isFocused ? 1.5 : 1,
                    },
                  ]}
                >
                  {/* Header + stage badges */}
                  <View style={s.headBlock}>
                    <Text style={[s.projectTitle, { color: palette.text }]}>
                      {item.title}
                    </Text>
                    <View style={s.badgeRow}>
                      {hasActiveWf && wf?.instanceId ? (
                        <ApprovalStageBadgeButton
                          entityType="project_opening"
                          entityId={item.projectId}
                          entityTitle={item.title}
                          workflowState={wf}
                        />
                      ) : (
                        <View
                          style={[
                            s.pill,
                            {
                              backgroundColor: palette.warningSoft,
                              borderColor: withOpacity(palette.warning, 0.4),
                            },
                          ]}
                        >
                          <Text
                            style={[s.pillText, { color: palette.warning }]}
                          >
                            Awaiting Head approval
                          </Text>
                        </View>
                      )}
                      <View
                        style={[
                          s.pill,
                          {
                            backgroundColor: palette.surface,
                            borderColor: palette.border,
                          },
                        ]}
                      >
                        <Text
                          style={[s.pillText, { color: palette.mutedLabel }]}
                        >
                          {item.fundingNotRequired
                            ? "No funding required"
                            : "Funded project"}
                        </Text>
                      </View>
                      {showQuorum && wf && (
                        <View
                          style={[
                            s.pill,
                            {
                              backgroundColor: palette.primarySoft,
                              borderColor: withOpacity(palette.primary, 0.35),
                            },
                          ]}
                        >
                          <Users size={11} color={palette.primary} />
                          <Text
                            style={[s.pillText, { color: palette.primary }]}
                          >
                            {`${wf.approvalsRecorded}/${wf.approvalsRequired} approved`}
                          </Text>
                        </View>
                      )}
                      {!!dueLabel && (
                        <View
                          style={[
                            s.pill,
                            {
                              backgroundColor: palette.surface,
                              borderColor: palette.border,
                            },
                          ]}
                        >
                          <Clock3 size={11} color={palette.mutedLabel} />
                          <Text
                            style={[s.pillText, { color: palette.mutedLabel }]}
                          >
                            {`Due ${dueLabel}`}
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text style={[s.requesterLine, { color: palette.mutedLabel }]}>
                      {`Requested by ${item.requestedByName || "Project creator"}${
                        submittedAt
                          ? ` · Submitted ${formatManilaDateTime(submittedAt, "")}`
                          : ""
                      }`}
                    </Text>
                  </View>

                  {/* Metadata summary grid */}
                  <View
                    style={[
                      s.metaGrid,
                      stackMeta && s.metaGridStacked,
                      {
                        backgroundColor: palette.surface,
                        borderColor: palette.border,
                      },
                    ]}
                  >
                    <View style={s.metaCell}>
                      <View style={s.metaLabelRow}>
                        <FolderKanban size={11.5} color={palette.mutedLabel} />
                        <Text style={[s.metaK, { color: palette.mutedLabel }]}>
                          Office
                        </Text>
                      </View>
                      <Text style={[s.metaV, { color: palette.text }]}>
                        {item.officeName || "Office workspace"}
                      </Text>
                    </View>
                    <View style={s.metaCell}>
                      <View style={s.metaLabelRow}>
                        <UserCheck size={11.5} color={palette.mutedLabel} />
                        <Text style={[s.metaK, { color: palette.mutedLabel }]}>
                          Project Lead
                        </Text>
                      </View>
                      <Text style={[s.metaV, { color: palette.text }]}>
                        {item.projectLeadName || "Unassigned"}
                      </Text>
                    </View>
                    <View style={s.metaCell}>
                      <View style={s.metaLabelRow}>
                        <Calendar size={11.5} color={palette.mutedLabel} />
                        <Text style={[s.metaK, { color: palette.mutedLabel }]}>
                          Schedule
                        </Text>
                      </View>
                      <Text style={[s.metaV, { color: palette.text }]}>
                        {item.startDate && item.targetDate
                          ? `${formatManilaDate(item.startDate, item.startDate)} → ${formatManilaDate(item.targetDate, item.targetDate)}${
                              days
                                ? ` (${days} ${days === 1 ? "day" : "days"})`
                                : ""
                            }`
                          : item.startDate
                            ? `Starts ${formatManilaDate(item.startDate, item.startDate)}`
                            : item.targetDate
                              ? `Target ${formatManilaDate(item.targetDate, item.targetDate)}`
                              : "Schedule not set"}
                      </Text>
                    </View>
                    <View style={s.metaCell}>
                      <View style={s.metaLabelRow}>
                        <Users size={11.5} color={palette.mutedLabel} />
                        <Text style={[s.metaK, { color: palette.mutedLabel }]}>
                          Planned work & team
                        </Text>
                      </View>
                      <Text style={[s.metaV, { color: palette.text }]}>
                        {`${taskCount} ${taskCount === 1 ? "task" : "tasks"} · ${memberCount} ${memberCount === 1 ? "member" : "members"}`}
                      </Text>
                    </View>
                  </View>

                  {/* Description & Scope */}
                  <View style={s.copyStack}>
                    <View
                      style={[
                        s.copyCard,
                        {
                          backgroundColor: palette.surface,
                          borderColor: palette.border,
                        },
                      ]}
                    >
                      <Text style={[s.copyHeading, { color: palette.mutedLabel }]}>
                        DESCRIPTION
                      </Text>
                      <Text style={[s.copyBody, { color: palette.text }]}>
                        {item.description?.trim() ||
                          "No project description provided."}
                      </Text>
                    </View>
                    <View
                      style={[
                        s.copyCard,
                        {
                          backgroundColor: palette.surface,
                          borderColor: palette.border,
                        },
                      ]}
                    >
                      <Text style={[s.copyHeading, { color: palette.mutedLabel }]}>
                        SCOPE & DELIVERABLES
                      </Text>
                      <Text style={[s.copyBody, { color: palette.text }]}>
                        {item.scope?.trim() || "No scope statement provided."}
                      </Text>
                    </View>
                  </View>

                  {/* Planned tasks preview */}
                  {previewTasks.length > 0 && (
                    <View
                      style={[
                        s.tasksBox,
                        {
                          backgroundColor: palette.surface,
                          borderColor: palette.border,
                        },
                      ]}
                    >
                      <View style={s.tasksHead}>
                        <View style={s.metaLabelRow}>
                          <ListChecks size={12} color={palette.mutedLabel} />
                          <Text
                            style={[s.copyHeading, { color: palette.mutedLabel }]}
                          >
                            {`PLANNED TASKS (${taskCount})`}
                          </Text>
                        </View>
                        {remainingTasks > 0 && (
                          <Text
                            style={[s.moreText, { color: palette.mutedLabel }]}
                          >
                            {`+${remainingTasks} more in project`}
                          </Text>
                        )}
                      </View>
                      {previewTasks.map((task, idx) => (
                        <View
                          key={task.id}
                          style={[
                            s.taskRow,
                            idx > 0 && {
                              borderTopWidth: 1,
                              borderTopColor: palette.border,
                            },
                          ]}
                        >
                          <Text style={[s.taskTitle, { color: palette.text }]}>
                            {task.title}
                          </Text>
                          <Text
                            style={[s.taskMeta, { color: palette.mutedLabel }]}
                          >
                            {`${task.assigneeName || "Unassigned"}${
                              task.dueDate
                                ? ` · Due ${formatManilaDate(task.dueDate, task.dueDate)}`
                                : ""
                            }`}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}

                  {waitingOnOtherStage && wf && (
                    <Notice tone="info">
                      {`Waiting on: ${wf.nodeLabel || "Approval"}${
                        wf.currentAssignees && wf.currentAssignees.length > 0
                          ? ` (${wf.currentAssignees.join(", ")})`
                          : wf.targetRoleLabel
                            ? ` (${wf.targetRoleLabel})`
                            : ""
                      }${wf.nextNodeLabel ? ` · Next: ${wf.nextNodeLabel}` : ""}`}
                    </Notice>
                  )}

                  {/* Actions */}
                  <View style={s.actionsRow}>
                    <Button
                      compact
                      variant="outline"
                      disabled={action.busy}
                      icon={<ExternalLink size={13} color={palette.primary} />}
                      accessibilityLabel={`Open project ${item.title}`}
                      onPress={() => onOpenProject(item.projectId, item.title)}
                    >
                      Open project
                    </Button>
                    {canApprove && (
                      <Button
                        compact
                        disabled={action.busy}
                        icon={<Check size={13} color={palette.onPrimary} />}
                        accessibilityLabel={`Approve project ${item.title}`}
                        onPress={() => openDecision(item, "approve", wf)}
                      >
                        Approve project
                      </Button>
                    )}
                    {canReturn && (
                      <Button
                        compact
                        variant="outline"
                        disabled={action.busy}
                        icon={<RotateCcw size={13} color={palette.primary} />}
                        accessibilityLabel={`Return project ${item.title} for revisions`}
                        onPress={() => openDecision(item, "return", wf)}
                      >
                        Return for revisions
                      </Button>
                    )}
                    {canReject && (
                      <Button
                        compact
                        variant="danger"
                        disabled={action.busy}
                        icon={<X size={13} color={palette.onDanger} />}
                        accessibilityLabel={`Decline project ${item.title}`}
                        onPress={() => openDecision(item, "reject", wf)}
                      >
                        Decline
                      </Button>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </Card>

      {Boolean(decisionTarget) && (
        <Sheet
          open
          busy={action.busy}
          actionError={action.error}
          title={
            decisionTarget!.mode === "approve"
              ? "Approve project for activation"
              : decisionTarget!.mode === "return"
                ? "Return project for revisions"
                : "Decline project proposal"
          }
          onClose={closeSheet}
          footer={
            <Button
              busy={action.busy}
              variant={
                decisionTarget!.mode === "approve" ? "primary" : "danger"
              }
              icon={
                decisionTarget!.mode === "approve" ? (
                  <Check size={15} color={palette.onPrimary} />
                ) : decisionTarget!.mode === "return" ? (
                  <RotateCcw size={15} color={palette.onDanger} />
                ) : (
                  <X size={15} color={palette.onDanger} />
                )
              }
              onPress={submitDecision}
            >
              {decisionTarget!.mode === "approve"
                ? "Confirm approval"
                : decisionTarget!.mode === "return"
                  ? "Return project"
                  : "Decline project"}
            </Button>
          }
        >
          <Notice tone={decisionTarget!.mode === "approve" ? "info" : "warning"}>
            {decisionTarget!.mode === "approve"
              ? `Approving "${decisionTarget!.item.title}" advances the approval flow. Once all stages pass, status moves to Waiting for activation without starting automatically.`
              : decisionTarget!.mode === "return"
                ? `Return "${decisionTarget!.item.title}" to ${decisionTarget!.item.requestedByName || "the project creator"} with clear revision notes.`
                : `Declining "${decisionTarget!.item.title}" closes this project proposal and notifies ${decisionTarget!.item.requestedByName || "the project creator"}.`}
          </Notice>

          <Field
            label={
              decisionTarget!.mode === "approve"
                ? "Approval note (optional)"
                : decisionTarget!.mode === "return"
                  ? "Revision feedback"
                  : "Decline reason"
            }
            required={decisionTarget!.mode !== "approve"}
            multiline
            maxLength={MAX_APPROVAL_FEEDBACK}
            showCount
            editable={!action.busy}
            value={feedback}
            error={feedbackError}
            placeholder={
              decisionTarget!.mode === "approve"
                ? "Optional guidance for activation or kickoff…"
                : "Explain what details, schedule, or scope need attention…"
            }
            onChangeText={(next) => {
              setFeedback(next);
              if (feedbackError) setFeedbackError(undefined);
            }}
          />
        </Sheet>
      )}
    </>
  );
}

const s = StyleSheet.create({
  subtitle: {
    fontSize: 12.5,
    lineHeight: 17,
  },
  list: {
    gap: 12,
  },
  projectBox: {
    borderRadius: 16,
    padding: 13,
    gap: 10,
  },
  headBlock: {
    gap: 6,
  },
  projectTitle: {
    fontSize: 15.5,
    lineHeight: 21,
    fontWeight: "800",
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  pillText: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  requesterLine: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
  },
  metaGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
  },
  metaGridStacked: {
    flexDirection: "column",
  },
  metaCell: {
    flexGrow: 1,
    flexBasis: 130,
    gap: 2,
  },
  metaLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  metaK: {
    fontSize: 11,
    fontWeight: "600",
  },
  metaV: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  copyStack: {
    gap: 8,
  },
  copyCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 4,
  },
  copyHeading: {
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  copyBody: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  tasksBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 6,
  },
  tasksHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    flexWrap: "wrap",
  },
  moreText: {
    fontSize: 11.5,
    fontWeight: "500",
  },
  taskRow: {
    paddingTop: 6,
    gap: 2,
  },
  taskTitle: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: "700",
  },
  taskMeta: {
    fontSize: 11.5,
    lineHeight: 16,
    fontVariant: ["tabular-nums"],
  },
  actionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingTop: 2,
  },
});
