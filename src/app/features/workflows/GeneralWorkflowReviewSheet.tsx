import { StyleSheet, View } from "react-native";
import AlertTriangle from "lucide-react-native/icons/triangle-alert";
import Clock3 from "lucide-react-native/icons/clock-3";
import GitBranch from "lucide-react-native/icons/git-branch";
import Users from "lucide-react-native/icons/users";
import {
  Button,
  Card,
  DetailGroup,
  LabelValue,
  Notice,
  Sheet,
  radius,
  space,
  withOpacity,
} from "../../components/ui";
import { useTheme } from "../../components/ui/Appearance";
import { Text } from "../../components/ui/Typography";
import { formatManilaDateTime } from "../../../core/web/app/shared/calendarDisplay";
import { formatPeso } from "../../../core/web/app/shared/currency";
import { isAdminRole } from "../../../core/web/app/shared/roles";
import type { PendingWorkflowApproval } from "../../../core/web/app/features/workflows/types";
import { useAuth } from "../authentication";
import { ApprovalJourneyStrip } from "./ApprovalJourneyStrip";
import { WorkflowActionBar } from "./WorkflowActionBar";
import {
  formatWorkflowQueueMeta,
  workflowEntityLabel,
} from "./pendingApprovalRouting";
import type { ReturnedWorkflowInstance } from "./useWorkflowStates";

export interface GeneralWorkflowReviewSheetProps {
  open: boolean;
  onClose: () => void;
  pendingItem?: PendingWorkflowApproval | null;
  returnedItem?: ReturnedWorkflowInstance | null;
  onCompleted?: () => Promise<void> | void;
}

/**
 * Native review & resubmission bottom sheet for `general_request` workflow
 * instances (and fallback custom workflow approvals without a domain screen).
 */
export function GeneralWorkflowReviewSheet({
  open,
  onClose,
  pendingItem = null,
  returnedItem = null,
  onCompleted,
}: GeneralWorkflowReviewSheetProps) {
  const { profile } = useAuth();
  const palette = useTheme();
  const isAdmin = isAdminRole(profile?.role);

  const active = pendingItem || returnedItem;
  const title =
    pendingItem?.entityTitle ||
    returnedItem?.entityTitle ||
    "Approval request";
  const description = pendingItem
    ? `${pendingItem.workflowName} · v${pendingItem.versionNumber}`
    : returnedItem
      ? `${returnedItem.workflowName} · Returned for revision`
      : undefined;

  const meta = pendingItem ? formatWorkflowQueueMeta(pendingItem) : null;
  const returnedAmount = Number(returnedItem?.contextSnapshot?.amount);
  const hasReturnedAmount =
    Number.isFinite(returnedAmount) && returnedAmount > 0;

  const isRequesterOnPending = Boolean(
    pendingItem && profile?.id && pendingItem.requesterId === profile.id,
  );

  const handleDone = async () => {
    await onCompleted?.();
    onClose();
  };

  return (
    <Sheet
      open={open && Boolean(active)}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <View style={s.footerRow}>
          <Button variant="outline" compact onPress={onClose}>
            Close
          </Button>
        </View>
      }
    >
      {pendingItem && meta ? (
        <View style={s.body}>
          <Card
            title="Approval details"
            icon={<GitBranch size={16} color={palette.primary} />}
            badge={meta.stageLabel}
          >
            <View style={s.pillRow}>
              <View
                style={[
                  s.pill,
                  {
                    backgroundColor: palette.primarySoft,
                    borderColor: withOpacity(palette.primary, 0.35),
                  },
                ]}
              >
                <Text style={[s.pillText, { color: palette.primary }]}>
                  {workflowEntityLabel(
                    pendingItem.entityType,
                    pendingItem.workflowName,
                  )}
                </Text>
              </View>
              {meta.quorumLabel && (
                <View
                  style={[
                    s.pill,
                    {
                      backgroundColor: palette.blueSoft,
                      borderColor: withOpacity(palette.blue, 0.35),
                    },
                  ]}
                >
                  <Users size={11} color={palette.blue} />
                  <Text style={[s.pillText, { color: palette.blue }]}>
                    {meta.quorumLabel}
                  </Text>
                </View>
              )}
              {meta.amountLabel && (
                <View
                  style={[
                    s.pill,
                    {
                      backgroundColor: palette.warningSoft,
                      borderColor: withOpacity(palette.warning, 0.4),
                    },
                  ]}
                >
                  <Text style={[s.pillText, { color: palette.warning }]}>
                    {meta.amountLabel}
                  </Text>
                </View>
              )}
              {meta.dueLabel && (
                <View
                  style={[
                    s.pill,
                    {
                      backgroundColor: meta.overdue
                        ? palette.dangerSoft
                        : palette.background,
                      borderColor: meta.overdue
                        ? withOpacity(palette.danger, 0.4)
                        : palette.border,
                    },
                  ]}
                >
                  {meta.overdue ? (
                    <AlertTriangle size={11} color={palette.danger} />
                  ) : (
                    <Clock3 size={11} color={palette.muted} />
                  )}
                  <Text
                    style={[
                      s.pillText,
                      { color: meta.overdue ? palette.danger : palette.muted },
                    ]}
                  >
                    {meta.dueLabel}
                  </Text>
                </View>
              )}
            </View>

            <DetailGroup>
              <LabelValue
                label="Submitted by"
                value={pendingItem.requesterName || "Staff member"}
              />
              {Boolean(pendingItem.officeName) && (
                <LabelValue label="Office" value={pendingItem.officeName!} />
              )}
              <LabelValue
                label="Stage role"
                value={
                  pendingItem.targetRoleLabel ||
                  pendingItem.targetRoleKey ||
                  "Assigned reviewer"
                }
              />
              <LabelValue
                label="Stage entered"
                value={formatManilaDateTime(pendingItem.enteredAt)}
              />
            </DetailGroup>
          </Card>

          <ApprovalJourneyStrip
            entityType={pendingItem.entityType}
            entityId={pendingItem.entityId}
            entityTitle={pendingItem.entityTitle}
            compact
          />

          {isRequesterOnPending ? (
            <Notice tone="warning">
              You submitted this request. Separation of Duties requires an
              independent approver to decide this stage.
            </Notice>
          ) : (
            <Card title="Record your decision">
              <WorkflowActionBar
                tokenId={pendingItem.tokenId}
                instanceId={pendingItem.instanceId}
                mode="decide"
                canReturn={pendingItem.canReturn}
                canReject={pendingItem.canReject}
                isRequester={isRequesterOnPending}
                isAdmin={isAdmin}
                onCompleted={handleDone}
              />
            </Card>
          )}
        </View>
      ) : returnedItem ? (
        <View style={s.body}>
          <Card
            title="Returned for revision"
            icon={<GitBranch size={16} color={palette.warning} />}
            badge="Action needed"
          >
            <DetailGroup>
              <LabelValue label="Workflow" value={returnedItem.workflowName} />
              <LabelValue
                label="Started"
                value={formatManilaDateTime(returnedItem.startedAt)}
              />
              {hasReturnedAmount && (
                <LabelValue
                  label="Amount"
                  value={formatPeso(returnedAmount)}
                />
              )}
            </DetailGroup>
            <Notice tone="warning">
              Review the feedback from the returning approver, add a note on
              what changed, and resubmit to restart approval.
            </Notice>
          </Card>

          <Card title="Resubmit request">
            <WorkflowActionBar
              instanceId={returnedItem.id}
              mode="resubmit"
              isRequester
              isAdmin={isAdmin}
              onCompleted={handleDone}
            />
          </Card>
        </View>
      ) : null}
    </Sheet>
  );
}

const s = StyleSheet.create({
  body: { gap: space.md },
  footerRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  pillRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: radius.control,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  pillText: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
});
