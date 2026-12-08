import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import Check from "lucide-react-native/icons/check";
import Clock3 from "lucide-react-native/icons/clock-3";
import ExternalLink from "lucide-react-native/icons/external-link";
import RotateCcw from "lucide-react-native/icons/rotate-ccw";
import ShieldCheck from "lucide-react-native/icons/shield-check";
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
import { confirmAction } from "../../shared/confirm";
import { useAction } from "../../shared/useAction";
import { PublicMessageError } from "../../shared/userMessages";
import { useAuth } from "../authentication";
import { isAdminRole } from "../../../core/web/app/shared/roles";
import { INPUT_LIMITS } from "../../../core/web/app/shared/inputLimits";
import { formatManilaDateTime } from "../../../core/web/app/shared/calendarDisplay";
import { exceedsCentavos, formatPeso } from "../../../core/web/app/shared/currency";
import type { PendingFundingCertification } from "../../../core/web/app/features/project-setup/types";
import { advanceWorkflowToken } from "../../../core/web/app/features/workflows/services/workflowService";
import { getWorkflowEntityCapabilities } from "../../../core/web/app/features/workflows/types";
import {
  ApprovalStageBadgeButton,
  broadcastWorkflowDomainRefresh,
  useWorkflowStates,
} from "../workflows";
import { decideLegacyProjectFundingCertification } from "./projectFundingCertificationService";
import { nativeWindow } from "../../../platform/webRuntime";

export interface ProjectFundingCertificationsCardProps {
  items: PendingFundingCertification[];
  loading?: boolean;
  error?: unknown;
  onRetry?: () => Promise<void> | void;
  onChanged: () => Promise<unknown> | void;
  onOpenProject?: (projectId: string, title: string) => void;
  focusRequestId?: string;
  focusProjectId?: string;
}

export function ProjectFundingCertificationsCard({
  items,
  loading = false,
  error,
  onRetry,
  onChanged,
  onOpenProject,
  focusRequestId,
  focusProjectId,
}: ProjectFundingCertificationsCardProps) {
  const { profile } = useAuth();
  const palette = useTheme();
  const { isDark } = useAppearance();
  const { toast } = useToast();
  const action = useAction();
  const insetBg = isDark ? withOpacity(palette.background, 0.72) : "#f7f9fd";

  const isAdmin = isAdminRole(profile?.role);
  const wfCaps = getWorkflowEntityCapabilities("project_funding");

  const requestIds = useMemo(() => items.map((item) => item.id), [items]);
  const wfStates = useWorkflowStates(
    "project_funding",
    requestIds,
    items.length > 0,
  );

  const [declineTarget, setDeclineTarget] = useState<{
    item: PendingFundingCertification;
    mode: "return" | "reject";
  } | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | undefined>();

  if (!loading && !error && items.length === 0) {
    return null;
  }

  const closeSheet = () => {
    if (action.busy) return;
    action.clear();
    setDeclineTarget(null);
    setReason("");
    setReasonError(undefined);
  };

  const runDecision = async (
    item: PendingFundingCertification,
    mode: "approve" | "return" | "reject",
    remarks: string,
  ) => {
    if (isAdmin) {
      throw new PublicMessageError(
        "You don't have access to do this. Refresh the page or contact your Office Head.",
      );
    }
    const wf = wfStates.states[item.id] ?? null;
    const hasLiveWf = Boolean(wf && wf.instanceStatus === "in_progress");
    const tokenId = hasLiveWf
      ? wf?.canAct
        ? wf.tokenId || null
        : null
      : item.workflowTokenId || null;
    const stageLabel = item.workflowStageLabel || wf?.nodeLabel || null;
    const roleLabel = item.workflowRoleLabel || wf?.targetRoleLabel || null;
    const isHeadStage = item.status === "pending";
    const approve = mode === "approve";

    if (approve) {
      const confirmTitle = stageLabel
        ? `Approve "${stageLabel}"?`
        : isHeadStage
          ? "Endorse project funding?"
          : "Certify and reserve funds?";
      const confirmBody = tokenId
        ? `Approve ${formatPeso(item.totalAmount)} for "${item.projectTitle}" at ${stageLabel || "current stage"}${roleLabel ? ` (${roleLabel})` : ""}. When all workflow approval steps finish, funds are reserved from the annual accounts.`
        : isHeadStage
          ? `Endorse ${formatPeso(item.totalAmount)} for "${item.projectTitle}" and forward to Accounting Staff for certification.`
          : `Certify ${formatPeso(item.totalAmount)} for "${item.projectTitle}" and reserve funds from the annual accounts.`;
      const confirmButton =
        !isHeadStage && item.canCertify
          ? "Certify & reserve funds"
          : isHeadStage && item.canEndorse
            ? "Endorse for Accounting"
            : "Approve funding";
      const ok = await confirmAction(confirmTitle, confirmBody, confirmButton);
      if (!ok) return false;
    }

    if (tokenId) {
      const result = await advanceWorkflowToken(tokenId, mode, remarks);
      broadcastWorkflowDomainRefresh();
      nativeWindow.dispatchEvent({ type: "eflow:project-setup" });
      nativeWindow.dispatchEvent({ type: "eflow:finance-updated" });
      toast(
        mode === "return"
          ? "Project funding returned for revision."
          : mode === "reject"
            ? "Project funding request declined."
            : result.status === "completed"
              ? "Project funding certified and reserved."
              : "Stage approved — forwarded to next approver.",
        approve ? "success" : "warning",
      );
    } else {
      await decideLegacyProjectFundingCertification({
        requestId: item.id,
        isHeadStage,
        approve,
        reason: remarks,
      });
      broadcastWorkflowDomainRefresh();
      nativeWindow.dispatchEvent({ type: "eflow:project-setup" });
      nativeWindow.dispatchEvent({ type: "eflow:finance-updated" });
      toast(
        mode === "return"
          ? "Project funding returned for revision."
          : mode === "reject"
            ? "Project funding request declined."
            : isHeadStage
              ? "Project funding endorsed for Accounting."
              : "Project funding certified and reserved.",
        approve ? "success" : "warning",
      );
    }

    await Promise.all([Promise.resolve(onChanged()), wfStates.refresh()]);
    return true;
  };

  const handleApprove = (
    item: PendingFundingCertification,
    defaultRemark: string,
  ) => {
    if (action.busy) return;
    void action.run(async () => {
      await runDecision(item, "approve", defaultRemark);
    });
  };

  const handleDeclineSubmit = () => {
    if (!declineTarget || action.busy) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setReasonError("Add a short note before sending back or rejecting.");
      return;
    }
    setReasonError(undefined);
    const target = declineTarget;
    void action.run(async () => {
      const done = await runDecision(target.item, target.mode, trimmed);
      if (done) {
        setDeclineTarget(null);
        setReason("");
      }
    });
  };

  return (
    <>
      <Card
        title="Project funding approvals"
        icon={<ShieldCheck size={16} color={palette.warning} />}
        badge={`${items.length} pending`}
      >
        <Text style={[s.subtitle, { color: palette.mutedLabel }]}>
          Funded projects stay pending until all Project Funding approval steps
          and independent certification pass, then move to Waiting for
          activation.
        </Text>

        {Boolean(error) && (
          <ErrorState
            error={error}
            retry={onRetry ? () => void onRetry() : undefined}
          />
        )}

        {!declineTarget && Boolean(action.error) && (
          <ErrorState context="action" error={action.error} />
        )}

        {loading && items.length === 0 ? (
          <Loading
            label="Checking pending project funding approvals"
            layout="summary"
          />
        ) : (
          <View style={s.list}>
            {items.map((item) => {
              const wf = wfStates.states[item.id] ?? null;
              const hasLiveWf = Boolean(
                wf && wf.instanceStatus === "in_progress",
              );
              const tokenId = hasLiveWf
                ? wf?.tokenId || null
                : item.workflowTokenId || null;
              const stageLabel =
                wf?.nodeLabel || item.workflowStageLabel || null;
              const roleLabel =
                wf?.targetRoleLabel || item.workflowRoleLabel || null;
              const dueAt = wf?.dueAt || item.workflowDueAt || null;
              const dueLabel = dueAt ? formatManilaDateTime(dueAt, "") : "";
              const showQuorum = Boolean(
                wf &&
                  wf.approvalPolicy === "all_in_scope" &&
                  wf.approvalsRequired > 1,
              );
              const isHeadStage = item.status === "pending";
              const isRequesterOrEndorser = Boolean(
                profile?.id &&
                  (item.requestedBy === profile.id ||
                    item.headApprovedBy === profile.id),
              );
              const canActViaWorkflow = Boolean(
                !isAdmin &&
                  (hasLiveWf
                    ? Boolean(wf?.canAct && wf?.tokenId)
                    : Boolean(
                        item.workflowTokenId &&
                          (item.canActWorkflow ??
                            (item.canEndorse || item.canCertify)),
                      )),
              );
              const canLegacyEndorse =
                !isAdmin &&
                !hasLiveWf &&
                !tokenId &&
                isHeadStage &&
                Boolean(item.canEndorse);
              const canLegacyCertify =
                !isAdmin &&
                !hasLiveWf &&
                !tokenId &&
                !isRequesterOrEndorser &&
                Boolean(item.canCertify);
              const canActAny =
                canActViaWorkflow || canLegacyEndorse || canLegacyCertify;
              const canReturnViaWorkflow = Boolean(tokenId && wf?.canReturn);
              const canRejectViaWorkflow = Boolean(
                tokenId
                  ? wf
                    ? wf.canReject && wfCaps.allowRejection
                    : wfCaps.allowRejection
                  : true,
              );
              const submittedAt = item.createdAt
                ? formatManilaDateTime(item.createdAt, "")
                : "";
              const isFocused = Boolean(
                (focusRequestId && item.id === focusRequestId) ||
                  (!focusRequestId &&
                    focusProjectId &&
                    item.projectId === focusProjectId),
              );
              const primaryApproveLabel =
                !isHeadStage && item.canCertify
                  ? "Certify & reserve funds"
                  : isHeadStage && item.canEndorse
                    ? "Endorse for Accounting"
                    : "Approve funding";
              const defaultApproveRemark =
                !isHeadStage && item.canCertify
                  ? "Certified fund availability"
                  : isHeadStage && item.canEndorse
                    ? "Endorsed for Accounting certification"
                    : `Approved at ${stageLabel || "Project Funding"}`;

              return (
                <View
                  key={item.id}
                  style={[
                    s.reqBox,
                    {
                      backgroundColor: insetBg,
                      borderColor: isFocused ? palette.primary : palette.border,
                      borderWidth: isFocused ? 1.5 : 1,
                    },
                  ]}
                >
                  <View style={s.topRow}>
                    <Text style={[s.projTitle, { color: palette.text }]}>
                      {item.projectTitle}
                    </Text>
                    <Text style={[s.totalAmt, { color: palette.text }]}>
                      {formatPeso(item.totalAmount)}
                    </Text>
                  </View>

                  <View style={s.badgeRow}>
                    {wf?.instanceId ? (
                      <ApprovalStageBadgeButton
                        entityType="project_funding"
                        entityId={item.id}
                        entityTitle={`${item.projectTitle} · ${formatPeso(item.totalAmount)}`}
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
                          {stageLabel
                            ? stageLabel
                            : isHeadStage
                              ? "Pending Head approval"
                              : "Pending Accounting certification"}
                        </Text>
                      </View>
                    )}
                    {!!roleLabel && (
                      <View
                        style={[
                          s.pill,
                          {
                            backgroundColor: palette.surface,
                            borderColor: palette.border,
                          },
                        ]}
                      >
                        <Text style={[s.pillText, { color: palette.text }]}>
                          {roleLabel}
                        </Text>
                      </View>
                    )}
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
                        <Text style={[s.pillText, { color: palette.primary }]}>
                          {`${wf.approvalsRecorded} of ${wf.approvalsRequired} approved`}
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

                  <Text style={[s.metaLine, { color: palette.mutedLabel }]}>
                    {`Requested by ${item.requestedByName}${
                      item.headApprovedByName
                        ? ` · Endorsed by ${item.headApprovedByName}`
                        : ""
                    }${submittedAt ? ` · ${submittedAt}` : ""}${
                      item.publicationState === "draft"
                        ? " · Pending project"
                        : ""
                    }`}
                  </Text>

                  {!!item.reason && (
                    <Text style={[s.reasonLine, { color: palette.text }]}>
                      <Text style={{ fontWeight: "700" }}>Justification: </Text>
                      {item.reason}
                    </Text>
                  )}

                  {item.lines.length > 0 && (
                    <View
                      style={[
                        s.linesBox,
                        {
                          backgroundColor: palette.surface,
                          borderColor: palette.border,
                        },
                      ]}
                    >
                      {item.lines.map((line, idx) => {
                        const insufficient = exceedsCentavos(
                          line.amount,
                          line.available,
                        );
                        return (
                          <View
                            key={`${item.id}-${line.partitionId}-${idx}`}
                            style={[
                              s.lineRow,
                              idx > 0 && {
                                borderTopWidth: 1,
                                borderTopColor: palette.border,
                              },
                            ]}
                          >
                            <View style={s.lineLeft}>
                              <Text
                                style={[s.lineName, { color: palette.text }]}
                              >
                                {`${line.fiscalYear ? `FY ${line.fiscalYear} · ` : ""}${line.sourceName}`}
                              </Text>
                              <Text
                                style={[
                                  s.lineAvail,
                                  {
                                    color: insufficient
                                      ? palette.danger
                                      : palette.mutedLabel,
                                  },
                                ]}
                              >
                                {`${formatPeso(line.available)} available${insufficient ? " · Insufficient" : ""}`}
                              </Text>
                            </View>
                            <Text style={[s.lineAmt, { color: palette.text }]}>
                              {formatPeso(line.amount)}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  )}

                  {!canActAny && (
                    <Notice tone={isHeadStage ? "info" : "warning"}>
                      {stageLabel
                        ? `Waiting on ${stageLabel}${roleLabel ? ` (${roleLabel})` : ""}. Independent approver and separation-of-duties rules apply.`
                        : isHeadStage
                          ? "Step 1 of 2: Waiting for Office Head endorsement before Financial Officer (Accounting) certification can proceed."
                          : "Maker-checker safeguard: you cannot certify a funding request you submitted or endorsed. Another eligible Financial Officer (Accounting) must certify and reserve funds."}
                    </Notice>
                  )}

                  <View style={s.actionsRow}>
                    {Boolean(onOpenProject && item.projectId) && (
                      <Button
                        compact
                        variant="outline"
                        disabled={action.busy}
                        icon={<ExternalLink size={13} color={palette.primary} />}
                        accessibilityLabel={`Open project ${item.projectTitle}`}
                        onPress={() =>
                          onOpenProject!(item.projectId, item.projectTitle)
                        }
                      >
                        Open project
                      </Button>
                    )}
                    {canActAny && (
                      <>
                        <Button
                          compact
                          disabled={action.busy}
                          icon={<Check size={13} color={palette.onPrimary} />}
                          accessibilityLabel={`${primaryApproveLabel} for ${item.projectTitle}`}
                          onPress={() =>
                            handleApprove(item, defaultApproveRemark)
                          }
                        >
                          {primaryApproveLabel}
                        </Button>
                        {canReturnViaWorkflow && (
                          <Button
                            compact
                            variant="outline"
                            disabled={action.busy}
                            icon={
                              <RotateCcw size={13} color={palette.primary} />
                            }
                            accessibilityLabel={`Return funding for ${item.projectTitle}`}
                            onPress={() => {
                              action.clear();
                              setReason("");
                              setReasonError(undefined);
                              setDeclineTarget({ item, mode: "return" });
                            }}
                          >
                            Return
                          </Button>
                        )}
                        {canRejectViaWorkflow && (
                          <Button
                            compact
                            variant="danger"
                            disabled={action.busy}
                            icon={<X size={13} color={palette.onDanger} />}
                            accessibilityLabel={`Decline funding for ${item.projectTitle}`}
                            onPress={() => {
                              action.clear();
                              setReason("");
                              setReasonError(undefined);
                              setDeclineTarget({ item, mode: "reject" });
                            }}
                          >
                            Decline
                          </Button>
                        )}
                      </>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </Card>

      {Boolean(declineTarget) && (
        <Sheet
          open
          busy={action.busy}
          actionError={action.error}
          title={
            declineTarget!.mode === "return"
              ? "Return project funding request"
              : declineTarget!.item.status === "pending"
                ? "Decline project funding request"
                : "Decline project funding certification"
          }
          onClose={closeSheet}
          footer={
            <Button
              busy={action.busy}
              variant="danger"
              icon={
                declineTarget!.mode === "return" ? (
                  <RotateCcw size={15} color={palette.onDanger} />
                ) : (
                  <X size={15} color={palette.onDanger} />
                )
              }
              onPress={handleDeclineSubmit}
            >
              {declineTarget!.mode === "return"
                ? "Return for revision"
                : declineTarget!.item.status === "pending"
                  ? "Decline request"
                  : "Decline certification"}
            </Button>
          }
        >
          <Notice tone="warning">
            {`Explain why ${formatPeso(declineTarget!.item.totalAmount)} for "${declineTarget!.item.projectTitle}" ${
              declineTarget!.mode === "return"
                ? "needs changes before approval"
                : "cannot be approved right now"
            }.`}
          </Notice>
          <View style={s.reasonWrap}>
            <Field
              label={
                declineTarget!.mode === "return"
                  ? "Revision reason"
                  : "Decline reason"
              }
              required
              multiline
              maxLength={INPUT_LIMITS.REASON}
              editable={!action.busy}
              value={reason}
              error={reasonError}
              placeholder="Enter a clear explanation…"
              onChangeText={(next) => {
                setReason(next);
                if (reasonError) setReasonError(undefined);
              }}
            />
            <Text style={[s.counter, { color: palette.mutedLabel }]}>
              {`${reason.length}/${INPUT_LIMITS.REASON}`}
            </Text>
          </View>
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
    gap: 10,
  },
  reqBox: {
    borderRadius: 16,
    padding: 13,
    gap: 8,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  projTitle: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "800",
  },
  totalAmt: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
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
  metaLine: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
  },
  reasonLine: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  linesBox: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 6,
  },
  lineRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
    paddingTop: 6,
  },
  lineLeft: {
    flex: 1,
    gap: 2,
  },
  lineName: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: "700",
  },
  lineAvail: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  lineAmt: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  actionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingTop: 2,
  },
  reasonWrap: {
    gap: 4,
  },
  counter: {
    fontSize: 11,
    lineHeight: 14,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
});
