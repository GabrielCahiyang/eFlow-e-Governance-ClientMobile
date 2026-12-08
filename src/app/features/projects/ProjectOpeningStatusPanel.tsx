import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import Check from "lucide-react-native/icons/check";
import Clock3 from "lucide-react-native/icons/clock-3";
import GitBranch from "lucide-react-native/icons/git-branch";
import RotateCcw from "lucide-react-native/icons/rotate-ccw";
import Send from "lucide-react-native/icons/send";
import ShieldCheck from "lucide-react-native/icons/shield-check";
import Users from "lucide-react-native/icons/users";
import {
  Button,
  Card,
  DetailGroup,
  ErrorState,
  Field,
  LabelValue,
  Notice,
  Sheet,
  withOpacity,
} from "../../components/ui";
import { useAppearance, useTheme } from "../../components/ui/Appearance";
import { useToast } from "../../components/ui/Toast";
import { Text } from "../../components/ui/Typography";
import { useAction } from "../../shared/useAction";
import { confirmAction } from "../../shared/confirm";
import { useAuth } from "../authentication";
import { isAdminRole } from "../../../core/web/app/shared/roles";
import { isAppointedOfficeHead } from "../../../core/web/app/shared/officeAuthority";
import {
  formatManilaDate,
  formatManilaDateTime,
} from "../../../core/web/app/shared/calendarDisplay";
import { isProjectWaitingForActivation } from "../../../core/web/app/features/projects/services/projectMappers";
import {
  decideNonHeadProjectApproval,
  resubmitProjectForHeadApproval,
} from "../../../core/web/app/features/projects/services/projectLifecycleService";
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
import { nativeWindow } from "../../../platform/webRuntime";

const MAX_APPROVAL_FEEDBACK = 2000;

export interface ProjectOpeningStatusPanelProps {
  project: Project;
  workflowState?: WorkflowActiveEntityState | null;
  workflowLoading?: boolean;
  showOverviewSummary?: boolean;
  onChanged: () => Promise<void> | void;
}

/**
 * Native Project Opening Approval & Resubmission panel for `planning` projects.
 * Supports multi-stage `project_opening` dynamic workflow approvals, Office Head
 * fallback when no dynamic instance exists, and creator resubmission on return.
 */
export function ProjectOpeningStatusPanel({
  project,
  workflowState = null,
  workflowLoading = false,
  showOverviewSummary = false,
  onChanged,
}: ProjectOpeningStatusPanelProps) {
  const { profile, organization } = useAuth();
  const palette = useTheme();
  const { isDark } = useAppearance();
  const { toast } = useToast();
  const action = useAction();
  const insetBg = isDark ? withOpacity(palette.background, 0.72) : "#f7f9fd";

  const [hasLoadedJourney, setHasLoadedJourney] = useState(false);
  const [returnSheetOpen, setReturnSheetOpen] = useState(false);
  const [returnFeedback, setReturnFeedback] = useState("");
  const [returnError, setReturnError] = useState<string | undefined>();

  const handleJourneyLoaded = useCallback((journey: unknown) => {
    setHasLoadedJourney(Boolean(journey));
  }, []);

  if (project.status !== "planning") return null;

  const actorId = profile?.id || "";
  const isAdmin = isAdminRole(profile?.role);
  const isOfficeHead =
    !isAdmin &&
    Boolean(project.orgId && profile?.org_id === project.orgId) &&
    isAppointedOfficeHead(profile, organization ? [organization] : []);
  const isRequester = Boolean(
    actorId &&
      (project.projectApprovalRequestedBy === actorId ||
        project.createdBy === actorId),
  );
  const canResubmitApproval = Boolean(
    actorId &&
      !isAdmin &&
      (project.createdBy === actorId ||
        project.ownerId === actorId ||
        project.projectLeadId === actorId ||
        project.projectApprovalRequestedBy === actorId),
  );

  const isPendingApproval = project.projectApprovalStatus === "pending_head";
  const isReturnedForRevisions = project.projectApprovalStatus === "rejected";
  const waitingActivation = isProjectWaitingForActivation(project);

  const hasActiveWf = Boolean(
    isPendingApproval &&
      workflowState &&
      workflowState.instanceStatus === "in_progress",
  );
  const canActOnWf = Boolean(
    hasActiveWf &&
      !isAdmin &&
      !isRequester &&
      workflowState?.canAct &&
      workflowState?.tokenId,
  );
  const waitingOnOtherWfStage = Boolean(hasActiveWf && !canActOnWf);
  const canDecideLegacyHead = Boolean(
    isPendingApproval &&
      !hasActiveWf &&
      !workflowLoading &&
      isOfficeHead &&
      !isRequester,
  );
  const wfCaps = getWorkflowEntityCapabilities("project_opening");
  const showQuorum = Boolean(
    hasActiveWf &&
      workflowState &&
      workflowState.approvalPolicy === "all_in_scope" &&
      workflowState.approvalsRequired > 1,
  );
  const wfDueLabel =
    hasActiveWf && workflowState?.dueAt
      ? formatManilaDateTime(workflowState.dueAt, "")
      : "";

  const handleLegacyApprove = () => {
    void action.run(async () => {
      const confirmed = await confirmAction(
        "Approve project for activation?",
        `Approving "${project.title}" moves it to Waiting for activation without starting automatically.`,
        "Approve project",
      );
      if (!confirmed) return;
      const res = await decideNonHeadProjectApproval(project.id, true, "");
      broadcastWorkflowDomainRefresh();
      toast(
        res?.projectApprovalStatus === "pending_head"
          ? "Stage approved — forwarded to next approver."
          : "Project approved. Status is now Waiting for activation.",
        "success",
      );
      await onChanged();
    });
  };

  const handleLegacyReturn = () => {
    const trimmed = returnFeedback.trim();
    if (!trimmed) {
      setReturnError("Add a short note before sending back or rejecting.");
      return;
    }
    setReturnError(undefined);
    void action.run(async () => {
      await decideNonHeadProjectApproval(project.id, false, trimmed);
      setReturnSheetOpen(false);
      setReturnFeedback("");
      broadcastWorkflowDomainRefresh();
      toast("Project returned for revisions.", "info");
      await onChanged();
    });
  };

  const handleResubmit = () => {
    void action.run(async () => {
      const confirmed = await confirmAction(
        "Resubmit project for approval?",
        `Submit "${project.title}" back into the project opening approval flow.`,
        "Resubmit for approval",
      );
      if (!confirmed) return;
      await resubmitProjectForHeadApproval(project.id);
      broadcastWorkflowDomainRefresh();
      toast("Project resubmitted for approval.", "success");
      await onChanged();
    });
  };

  const showJourney = Boolean(
    workflowState?.instanceId || isPendingApproval || isReturnedForRevisions,
  );

  return (
    <View style={s.root}>
      {showOverviewSummary && (
        <Card title="Project proposal summary">
          <DetailGroup>
            <LabelValue
              label="Schedule"
              value={
                project.startDate && project.targetDate
                  ? `${formatManilaDate(project.startDate, project.startDate)} → ${formatManilaDate(project.targetDate, project.targetDate)}`
                  : project.targetDate
                    ? `Target ${formatManilaDate(project.targetDate, project.targetDate)}`
                    : "Not set"
              }
            />
            <LabelValue
              label="Funding"
              value={
                project.fundingNotRequired
                  ? "No funding required"
                  : "Funded project"
              }
            />
          </DetailGroup>
          {!!project.description?.trim() && (
            <View style={s.copyBlock}>
              <Text style={[s.copyK, { color: palette.mutedLabel }]}>
                DESCRIPTION
              </Text>
              <Text style={[s.copyV, { color: palette.text }]}>
                {project.description.trim()}
              </Text>
            </View>
          )}
          {!!project.scope?.trim() && (
            <View style={s.copyBlock}>
              <Text style={[s.copyK, { color: palette.mutedLabel }]}>
                SCOPE & DELIVERABLES
              </Text>
              <Text style={[s.copyV, { color: palette.text }]}>
                {project.scope.trim()}
              </Text>
            </View>
          )}
        </Card>
      )}

      {showJourney && (
        <ApprovalJourneyStrip
          entityType="project_opening"
          entityId={project.id}
          entityTitle={project.title}
          compact
          onJourneyLoaded={handleJourneyLoaded}
        />
      )}

      {canActOnWf && workflowState?.tokenId && (
        <Card
          title={workflowState.nodeLabel || "Project opening approval"}
          icon={<GitBranch size={16} color={palette.primary} />}
          action={
            <ApprovalStageBadgeButton
              entityType="project_opening"
              entityId={project.id}
              entityTitle={project.title}
              workflowState={workflowState}
            />
          }
        >
          {(workflowState.targetRoleLabel || showQuorum || wfDueLabel) && (
            <View style={s.metaRow}>
              {!!workflowState.targetRoleLabel && (
                <View
                  style={[
                    s.pill,
                    { backgroundColor: insetBg, borderColor: palette.border },
                  ]}
                >
                  <Text style={[s.pillText, { color: palette.text }]}>
                    {workflowState.targetRoleLabel}
                  </Text>
                </View>
              )}
              {showQuorum && (
                <View
                  style={[
                    s.pill,
                    {
                      backgroundColor: palette.primarySoft,
                      borderColor: withOpacity(palette.primary, 0.35),
                    },
                  ]}
                >
                  <Users size={11.5} color={palette.primary} />
                  <Text style={[s.pillText, { color: palette.primary }]}>
                    {`${workflowState.approvalsRecorded} of ${workflowState.approvalsRequired} approved`}
                  </Text>
                </View>
              )}
              {!!wfDueLabel && (
                <View
                  style={[
                    s.pill,
                    { backgroundColor: insetBg, borderColor: palette.border },
                  ]}
                >
                  <Clock3 size={11.5} color={palette.mutedLabel} />
                  <Text style={[s.pillText, { color: palette.mutedLabel }]}>
                    {`Due ${wfDueLabel}`}
                  </Text>
                </View>
              )}
            </View>
          )}
          <WorkflowActionBar
            tokenId={workflowState.tokenId}
            instanceId={workflowState.instanceId}
            mode="decide"
            canReturn={workflowState.canReturn}
            canReject={workflowState.canReject && wfCaps.allowRejection}
            isRequester={isRequester}
            isAdmin={isAdmin}
            onCompleted={async () => {
              nativeWindow.dispatchEvent({ type: "eflow:project-setup" });
              await onChanged();
            }}
          />
        </Card>
      )}

      {waitingOnOtherWfStage && workflowState && !hasLoadedJourney && (
        <Card
          title="Project opening status"
          icon={<Clock3 size={16} color={palette.warning} />}
          action={
            <ApprovalStageBadgeButton
              entityType="project_opening"
              entityId={project.id}
              entityTitle={project.title}
              workflowState={workflowState}
            />
          }
        >
          <Text style={[s.waitingText, { color: palette.mutedLabel }]}>
            {`Waiting on: ${workflowState.nodeLabel || "Approval"}${
              workflowState.currentAssignees &&
              workflowState.currentAssignees.length > 0
                ? ` (${workflowState.currentAssignees.join(", ")})`
                : workflowState.targetRoleLabel
                  ? ` (${workflowState.targetRoleLabel})`
                  : ""
            }${
              workflowState.nextNodeLabel
                ? ` · Next: ${workflowState.nextNodeLabel}`
                : ""
            }`}
          </Text>
        </Card>
      )}

      {canDecideLegacyHead && (
        <Card
          title="Pending Office Head approval"
          icon={<ShieldCheck size={16} color={palette.warning} />}
        >
          <Text style={[s.waitingText, { color: palette.mutedLabel }]}>
            Review this non-Head project proposal. Approving moves it to Waiting
            for activation without starting automatically.
          </Text>
          <View style={s.actionsRow}>
            <Button
              busy={action.busy}
              icon={<Check size={15} color={palette.onPrimary} />}
              onPress={handleLegacyApprove}
            >
              Approve project
            </Button>
            <Button
              variant="outline"
              disabled={action.busy}
              icon={<RotateCcw size={15} color={palette.primary} />}
              onPress={() => {
                setReturnError(undefined);
                setReturnFeedback("");
                setReturnSheetOpen(true);
              }}
            >
              Return for revisions
            </Button>
          </View>
        </Card>
      )}

      {isPendingApproval &&
        !hasActiveWf &&
        !workflowLoading &&
        !canDecideLegacyHead &&
        !hasLoadedJourney && (
          <Notice tone="info">
            Submitted for Office Head approval. Once approved, status moves to
            Waiting for activation.
          </Notice>
        )}

      {isReturnedForRevisions && (
        <Card
          title="Revisions requested"
          icon={<RotateCcw size={16} color={palette.warning} />}
        >
          <Notice tone="warning">
            {project.projectApprovalFeedback?.trim() ||
              "Review the project details and resubmit for approval."}
          </Notice>
          {canResubmitApproval && (
            <Button
              busy={action.busy}
              icon={<Send size={15} color={palette.onPrimary} />}
              onPress={handleResubmit}
            >
              Resubmit for approval
            </Button>
          )}
        </Card>
      )}

      {waitingActivation && (
        <Notice tone="success">
          {project.activationScheduledAt && project.startDate
            ? `Approved and scheduled to activate on ${formatManilaDate(project.startDate, project.startDate)} (PHT).`
            : "Approved and waiting for activation. Open eFlow Web when ready to activate this project."}
        </Notice>
      )}

      {!isPendingApproval &&
        !isReturnedForRevisions &&
        !waitingActivation &&
        showOverviewSummary && (
          <Notice>
            Finish project details, lead, dates, and funding before adding tasks
            or people.
          </Notice>
        )}

      {!returnSheetOpen && Boolean(action.error) && (
        <ErrorState context="action" error={action.error} />
      )}

      <Sheet
        open={returnSheetOpen}
        busy={action.busy}
        actionError={action.error}
        title="Return project for revisions"
        onClose={() => {
          if (!action.busy) {
            action.clear();
            setReturnSheetOpen(false);
          }
        }}
        footer={
          <Button
            busy={action.busy}
            variant="danger"
            icon={<RotateCcw size={15} color={palette.onDanger} />}
            onPress={handleLegacyReturn}
          >
            Return project
          </Button>
        }
      >
        <Notice tone="warning">
          {`Send "${project.title}" back to the project creator with clear revision feedback.`}
        </Notice>
        <Field
          label="Revision feedback"
          required
          multiline
          maxLength={MAX_APPROVAL_FEEDBACK}
          showCount
          editable={!action.busy}
          value={returnFeedback}
          error={returnError}
          placeholder="Explain what details, schedule, or scope need to be updated…"
          onChangeText={(next) => {
            setReturnFeedback(next);
            if (returnError) setReturnError(undefined);
          }}
        />
      </Sheet>
    </View>
  );
}

const s = StyleSheet.create({
  root: {
    gap: 12,
  },
  copyBlock: {
    gap: 3,
  },
  copyK: {
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  copyV: {
    fontSize: 13,
    lineHeight: 19,
  },
  metaRow: {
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
  waitingText: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  actionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
});
