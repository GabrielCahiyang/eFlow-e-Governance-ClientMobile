import { StyleSheet, View } from "react-native";
import ClipboardCheck from "lucide-react-native/icons/clipboard-check";
import Clock3 from "lucide-react-native/icons/clock-3";
import RotateCcw from "lucide-react-native/icons/rotate-ccw";
import Users from "lucide-react-native/icons/users";
import {
  Button,
  Card,
  Notice,
  withOpacity,
} from "../../components/ui";
import { useAppearance, useTheme } from "../../components/ui/Appearance";
import { Text } from "../../components/ui/Typography";
import { useAuth } from "../authentication";
import { isAdminRole } from "../../../core/web/app/shared/roles";
import { formatManilaDateTime } from "../../../core/web/app/shared/calendarDisplay";
import type { Project } from "../../../core/web/app/features/projects/services/types";
import {
  getWorkflowEntityCapabilities,
  type WorkflowActiveEntityState,
} from "../../../core/web/app/features/workflows/types";
import {
  ApprovalJourneyStrip,
  ApprovalStageBadgeButton,
  WorkflowActionBar,
  broadcastWorkflowDomainRefresh,
} from "../workflows";

export interface ProjectCloseoutStatusPanelProps {
  project: Project;
  workflowState?: WorkflowActiveEntityState | null;
  canCloseout: boolean;
  isNonHeadProjectLead: boolean;
  onOpenCloseout: () => void;
  onChanged: () => Promise<void> | void;
}

/**
 * Native Project Closeout progress & clearance banner shown on active projects
 * with a pending `project_closeout` review or Head revision request.
 */
export function ProjectCloseoutStatusPanel({
  project,
  workflowState = null,
  canCloseout,
  isNonHeadProjectLead,
  onOpenCloseout,
  onChanged,
}: ProjectCloseoutStatusPanelProps) {
  const { profile } = useAuth();
  const palette = useTheme();
  const { isDark } = useAppearance();

  if (project.status !== "active") return null;
  const reviewStatus = project.completionReviewStatus ?? "none";
  if (reviewStatus !== "requested" && reviewStatus !== "changes_requested") {
    return null;
  }

  const isAdmin = isAdminRole(profile?.role);
  const isRequested = reviewStatus === "requested";
  const hasActiveWf = Boolean(
    isRequested &&
      workflowState?.instanceId &&
      workflowState.instanceStatus === "in_progress",
  );
  const canActWfDirectly = Boolean(
    hasActiveWf &&
      !isAdmin &&
      workflowState?.canAct &&
      workflowState?.tokenId &&
      (!canCloseout || Boolean(workflowState.nextNodeLabel)),
  );
  const waitingOnOtherStage = Boolean(
    hasActiveWf && !workflowState?.canAct,
  );
  const showQuorum = Boolean(
    hasActiveWf &&
      workflowState &&
      workflowState.approvalPolicy === "all_in_scope" &&
      workflowState.approvalsRequired > 1,
  );
  const dueLabel =
    hasActiveWf && workflowState?.dueAt
      ? formatManilaDateTime(workflowState.dueAt, "")
      : "";
  const wfCaps = getWorkflowEntityCapabilities("project_closeout");
  const insetSurface = isDark
    ? withOpacity(palette.background, 0.72)
    : "#f7f9fd";

  const waitingTarget = workflowState?.currentAssignees?.length
    ? workflowState.currentAssignees.join(", ")
    : workflowState?.targetRoleLabel || "";

  return (
    <Card
      title={
        isRequested
          ? "Project closeout review"
          : "Closeout changes requested"
      }
      icon={<ClipboardCheck size={16} color={palette.primary} />}
      badge={isRequested ? "In review" : "Changes requested"}
      badgeTone={isRequested ? "warning" : "danger"}
      style={{ gap: 10 }}
    >
      {isRequested && (
        <View style={styles.metaRow}>
          {hasActiveWf && workflowState && (
            <ApprovalStageBadgeButton
              entityType="project_closeout"
              entityId={project.id}
              entityTitle={project.title}
              workflowState={workflowState}
            />
          )}
          {showQuorum && workflowState && (
            <View
              style={[
                styles.metaPill,
                {
                  backgroundColor: insetSurface,
                  borderColor: palette.border,
                },
              ]}
            >
              <Users size={12} color={palette.mutedLabel} />
              <Text style={[styles.metaPillText, { color: palette.mutedLabel }]}>
                {workflowState.approvalsRecorded}/
                {workflowState.approvalsRequired} approved
              </Text>
            </View>
          )}
          {!!dueLabel && (
            <View
              style={[
                styles.metaPill,
                {
                  backgroundColor: insetSurface,
                  borderColor: palette.border,
                },
              ]}
            >
              <Clock3 size={12} color={palette.mutedLabel} />
              <Text style={[styles.metaPillText, { color: palette.mutedLabel }]}>
                Due {dueLabel}
              </Text>
            </View>
          )}
        </View>
      )}

      {isRequested && (
        <ApprovalJourneyStrip
          entityType="project_closeout"
          entityId={project.id}
          entityTitle={project.title}
          compact
        />
      )}

      {isRequested && (project.completionRequestedAt || project.completionRequestNote) && (
        <View
          style={[
            styles.noteBox,
            { backgroundColor: insetSurface, borderColor: palette.border },
          ]}
        >
          {!!project.completionRequestedAt && (
            <Text style={[styles.noteCaption, { color: palette.mutedLabel }]}>
              Submitted {formatManilaDateTime(project.completionRequestedAt)}
            </Text>
          )}
          {!!project.completionRequestNote && (
            <Text style={[styles.noteText, { color: palette.text }]}>
              Handover note: {project.completionRequestNote}
            </Text>
          )}
        </View>
      )}

      {reviewStatus === "changes_requested" && (
        <Notice tone="warning">
          {project.completionReviewFeedback
            ? `Office Head requested changes${
                project.completionReviewedAt
                  ? ` (${formatManilaDateTime(project.completionReviewedAt)})`
                  : ""
              }: ${project.completionReviewFeedback}`
            : "The Office Head requested changes before this project can be marked complete."}
        </Notice>
      )}

      {waitingOnOtherStage && workflowState && (
        <Notice tone="warning">
          {`Currently awaiting ${workflowState.nodeLabel || "another approval stage"}${
            waitingTarget ? ` (${waitingTarget})` : ""
          } before final completion.`}
        </Notice>
      )}

      {canActWfDirectly && workflowState?.tokenId && workflowState.instanceId && (
        <WorkflowActionBar
          instanceId={workflowState.instanceId}
          tokenId={workflowState.tokenId}
          mode="decide"
          canReturn={workflowState.canReturn}
          canReject={wfCaps.allowRejection && workflowState.canReject}
          isAdmin={isAdmin}
          onCompleted={async () => {
            broadcastWorkflowDomainRefresh();
            await onChanged();
          }}
        />
      )}

      {isRequested && canCloseout && !canActWfDirectly && (
        <Button
          variant="primary"
          icon={<ClipboardCheck size={16} color={palette.onPrimary} />}
          onPress={onOpenCloseout}
        >
          {waitingOnOtherStage
            ? "View closeout checks"
            : "Review & complete project"}
        </Button>
      )}

      {reviewStatus === "changes_requested" && isNonHeadProjectLead && (
        <Button
          variant="primary"
          icon={<RotateCcw size={16} color={palette.onPrimary} />}
          onPress={onOpenCloseout}
        >
          Resubmit completion review
        </Button>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  metaPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  metaPillText: {
    fontSize: 11.5,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  noteBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 4,
  },
  noteCaption: {
    fontSize: 11.5,
    fontWeight: "600",
  },
  noteText: {
    fontSize: 12.5,
    lineHeight: 18,
  },
});
