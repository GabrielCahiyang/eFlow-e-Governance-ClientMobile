import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Archive from "lucide-react-native/icons/archive";
import Check from "lucide-react-native/icons/check";
import ClipboardCheck from "lucide-react-native/icons/clipboard-check";
import ExternalLink from "lucide-react-native/icons/external-link";
import RotateCcw from "lucide-react-native/icons/rotate-ccw";
import Send from "lucide-react-native/icons/send";
import Wallet from "lucide-react-native/icons/wallet";
import X from "lucide-react-native/icons/x";
import { useAppearance, useTheme } from "../../components/ui/Appearance";
import {
  ActionBlockerGroup,
  Button,
  Card,
  ErrorState,
  Field,
  LabelValue,
  Loading,
  Notice,
  Row,
  Sheet,
  peso,
  withOpacity,
} from "../../components/ui";
import { Text } from "../../components/ui/Typography";
import { useAction } from "../../shared/useAction";
import { useToast } from "../../components/ui/Toast";
import { formDraftKey, useRetainedDraft } from "../../shared/formDraftMemory";
import { useFacts } from "../../shared/useFacts";
import { PublicMessageError } from "../../shared/userMessages";
import type { Navigate } from "../../shared/routes";
import { supabase } from "../../../platform/supabase";
import { nativeWindow } from "../../../platform/webRuntime";
import {
  archiveCompletedProject,
  completeProject,
  fetchProjectCompletionReadiness,
  requestProjectCompletionReview,
  returnProjectCompletionReview,
} from "../../../core/web/app/features/projects/services/projectLifecycleService";
import type { Project } from "../../../core/web/app/features/projects/services/types";
import { formatManilaDateTime } from "../../../core/web/app/shared/calendarDisplay";
import { formatPeso, toCentavos } from "../../../core/web/app/shared/currency";
import { WORKFLOWS_CHANGED_EVENT } from "../../../core/web/app/features/workflows/services/workflowService";
import { getWorkflowEntityCapabilities } from "../../../core/web/app/features/workflows/types";
import {
  ApprovalJourneyStrip,
  ApprovalStageBadgeButton,
  WorkflowActionBar,
  broadcastWorkflowDomainRefresh,
  useWorkflowStates,
} from "../workflows";
import { netProjectUpdates } from "./subscriptions";
import { useOfficeFinanceUpdates } from "../budget";
import { ProjectFinancialCloseoutSummaryCard } from "./ProjectFinancialCloseoutSummaryCard";

const MIN_RETURN_FEEDBACK = 5;
const MAX_RETURN_FEEDBACK = 2000;

async function readCloseout(id: string) {
  const checks = await fetchProjectCompletionReadiness(id);
  if (checks.projectId !== id || typeof checks.canComplete !== "boolean")
    throw new PublicMessageError(
      "Could not verify this project's completion checks.",
    );
  return checks;
}

export function ProjectCloseoutSheet({
  project,
  actor,
  mode,
  actorRole = "head",
  workspaceId,
  navigate,
  onOpenFunding,
  onClose,
  onSaved,
}: {
  project: Project;
  actor: string;
  mode: "complete" | "archive";
  actorRole?: "head" | "lead" | "approver";
  workspaceId?: string;
  navigate: Navigate;
  onOpenFunding: () => void;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const archive = mode === "archive";
  const isOfficeHead = actorRole === "head";
  const isNonHeadProjectLead = !archive && actorRole === "lead";
  const isWorkflowApprover = !archive && actorRole === "approver";
  const palette = useTheme();
  const { isDark } = useAppearance();
  const [returnMode, setReturnMode] = useState(false);
  const [returnError, setReturnError] = useState<string | undefined>();
  const [draft, updateDraft, clearDraft] = useRetainedDraft(
    formDraftKey(
      actor,
      "project-closeout:" + project.id + ":" + mode + ":" + actorRole,
    ),
    true,
    () => ({ note: "", returnFeedback: "" }),
  );
  const note = draft.note;
  const returnFeedback = draft.returnFeedback;
  const { toast } = useToast();
  const action = useAction();
  const close = () => {
    if (action.busy) return;
    action.clear();
    setReturnMode(false);
    setReturnError(undefined);
    onClose();
  };
  const facts = useFacts(
    JSON.stringify([
      "project-closeout",
      actor,
      workspaceId,
      project.id,
      archive,
      actorRole,
    ]),
    () => readCloseout(project.id),
  );
  const checks = facts.error ? undefined : facts.data;
  const completionReviewStatus =
    checks?.completionReviewStatus ?? project.completionReviewStatus ?? "none";
  const trackCloseoutWorkflow =
    !archive && completionReviewStatus === "requested";
  const workflowStates = useWorkflowStates(
    "project_closeout",
    [project.id],
    trackCloseoutWorkflow,
  );
  const closeoutWf = trackCloseoutWorkflow
    ? (workflowStates.states[project.id] ?? null)
    : null;

  const reload = useCallback(async () => {
    await Promise.all([facts.refresh(), workflowStates.refresh()]);
  }, [facts.refresh, workflowStates.refresh]);

  useEffect(() => {
    const onChange = () => void reload();
    const unsubscribe = netProjectUpdates(project.id, onChange);
    nativeWindow.addEventListener(WORKFLOWS_CHANGED_EVENT, onChange);
    return () => {
      unsubscribe();
      nativeWindow.removeEventListener(WORKFLOWS_CHANGED_EVENT, onChange);
    };
  }, [project.id, reload]);
  useOfficeFinanceUpdates(project.orgId || "", undefined, true, reload);

  const leadBlockers = checks
    ? checks.blockers.filter(
        (blocker) =>
          blocker.kind !== "lead_review" &&
          !(
            blocker.kind === "funding" &&
            blocker.status === "unreturned_project_funding"
          ),
      )
    : [];
  const unreturnedFundingBlocker = checks?.blockers.find(
    (blocker) =>
      blocker.kind === "funding" &&
      blocker.status === "unreturned_project_funding",
  );
  const displayedBlockers = isNonHeadProjectLead
    ? leadBlockers
    : (checks?.blockers ?? []);
  const requiresHeadCompletionReview = Boolean(
    checks?.requiresHeadCompletionReview,
  );
  const requiresCloseoutApprovalFlow = Boolean(
    checks?.requiresCloseoutApprovalFlow,
  );
  const closeoutStage1Label =
    checks?.closeoutStage1Label || "closeout clearance";

  const headReviewingSubmission = Boolean(
    isOfficeHead &&
      !archive &&
      requiresHeadCompletionReview &&
      completionReviewStatus === "requested",
  );
  const requiresHeadStage1Submit = Boolean(
    isOfficeHead &&
      !archive &&
      requiresCloseoutApprovalFlow &&
      completionReviewStatus !== "requested" &&
      !headReviewingSubmission,
  );
  const waitingOnCloseoutStage = Boolean(
    !archive &&
      completionReviewStatus === "requested" &&
      closeoutWf?.instanceId &&
      closeoutWf.instanceStatus === "in_progress" &&
      !closeoutWf.canAct,
  );
  const closeoutStageWaitReason =
    waitingOnCloseoutStage && closeoutWf
      ? `Currently awaiting ${closeoutWf.nodeLabel || "another approval stage"}${
          closeoutWf.currentAssignees && closeoutWf.currentAssignees.length > 0
            ? ` (${closeoutWf.currentAssignees.join(", ")})`
            : closeoutWf.targetRoleLabel
              ? ` (${closeoutWf.targetRoleLabel})`
              : ""
        } before this project can be marked complete.`
      : "";

  const canActWorkflowDirectly = Boolean(
    !archive &&
      completionReviewStatus === "requested" &&
      closeoutWf?.instanceId &&
      closeoutWf.instanceStatus === "in_progress" &&
      closeoutWf.canAct &&
      closeoutWf.tokenId &&
      (isWorkflowApprover || Boolean(closeoutWf.nextNodeLabel)),
  );
  const wfCaps = getWorkflowEntityCapabilities("project_closeout");

  const ready = (current: typeof checks) =>
    !!current &&
    current.blockers.length === 0 &&
    (archive ? current.status === "completed" : current.canComplete);

  const canSubmitLeadReview = Boolean(
    isNonHeadProjectLead &&
      checks &&
      !facts.loading &&
      !facts.error &&
      leadBlockers.length === 0 &&
      (checks.canRequestCompletionReview ??
        (checks.status === "active" && completionReviewStatus !== "requested")),
  );
  const canSubmitHeadStage1 = Boolean(
    requiresHeadStage1Submit &&
      checks &&
      !facts.loading &&
      !facts.error &&
      checks.blockers.length === 0 &&
      (checks.canRequestCompletionReview ?? checks.status === "active"),
  );

  const isUnfundedNoActivity = Boolean(
    checks?.financialCloseoutSummary?.fundingNotRequired &&
      !checks.hasProjectFinancialActivity,
  );

  const title = archive
    ? "Archive project"
    : isNonHeadProjectLead
      ? "Request completion review"
      : headReviewingSubmission
        ? "Review project completion"
        : "Complete project";

  const verifyActorSession = async () => {
    const session = await supabase.auth.getSession();
    if (session.error || session.data.session?.user.id !== actor)
      throw new PublicMessageError(
        "Sign in with the same account to continue.",
      );
  };

  const submitCompleteOrArchive = () =>
    action.run(async () => {
      await verifyActorSession();
      if (!isOfficeHead) {
        throw new PublicMessageError(
          "Only the appointed Office Head can complete or archive this project.",
        );
      }
      if (waitingOnCloseoutStage) {
        throw new PublicMessageError(
          closeoutStageWaitReason ||
            "This project closeout is waiting on another approval stage.",
        );
      }
      try {
        const current = await readCloseout(project.id);
        if (!ready(current))
          throw new PublicMessageError(
            "Project requirements changed. Review the updated checks.",
          );
        if (archive) await archiveCompletedProject(project.id, note);
        else await completeProject(project.id, note);
      } catch (error) {
        await reload();
        throw error;
      }
      clearDraft();
      broadcastWorkflowDomainRefresh();
      toast(
        archive
          ? "Project archived."
          : headReviewingSubmission
            ? "Project approved and marked complete."
            : "Project completed.",
        "success",
      );
      await onSaved().catch(() => {});
      onClose();
    });

  const submitForCloseoutReview = () =>
    action.run(async () => {
      await verifyActorSession();
      try {
        await requestProjectCompletionReview(project.id, note);
      } catch (error) {
        await reload();
        throw error;
      }
      clearDraft();
      broadcastWorkflowDomainRefresh();
      toast(
        requiresHeadStage1Submit
          ? `Submitted closeout for ${closeoutStage1Label}.`
          : "Submitted to the Office Head for completion review.",
        "success",
      );
      await reload();
      await onSaved().catch(() => {});
    });

  const submitReturnForChanges = () => {
    const trimmed = returnFeedback.trim();
    if (trimmed.length < MIN_RETURN_FEEDBACK) {
      setReturnError(
        `Enter at least ${MIN_RETURN_FEEDBACK} characters explaining what needs changes.`,
      );
      return;
    }
    setReturnError(undefined);
    void action.run(async () => {
      await verifyActorSession();
      try {
        await returnProjectCompletionReview(project.id, trimmed);
      } catch (error) {
        await reload();
        throw error;
      }
      clearDraft();
      setReturnMode(false);
      broadcastWorkflowDomainRefresh();
      toast("Returned to the Project Lead with requested changes.", "success");
      await reload();
      await onSaved().catch(() => {});
    });
  };

  const insetSurface = isDark
    ? withOpacity(palette.background, 0.72)
    : "#f7f9fd";
  const allChecksGreen = Boolean(
    checks &&
      displayedBlockers.length === 0 &&
      (ready(checks) ||
        (checks.status === "active" &&
          (isNonHeadProjectLead || requiresHeadStage1Submit))),
  );

  const renderFooter = () => {
    if (canActWorkflowDirectly) {
      return (
        <Button
          variant="outline"
          disabled={action.busy}
          icon={<X size={16} color={palette.primary} />}
          onPress={close}
        >
          Close
        </Button>
      );
    }
    if (returnMode && headReviewingSubmission) {
      return (
        <Row>
          <Button
            variant="outline"
            disabled={action.busy}
            onPress={() => {
              setReturnMode(false);
              setReturnError(undefined);
            }}
          >
            Back
          </Button>
          <Button
            variant="danger"
            busy={action.busy}
            disabled={returnFeedback.trim().length < MIN_RETURN_FEEDBACK}
            icon={<RotateCcw size={16} color={palette.onDanger} />}
            onPress={submitReturnForChanges}
          >
            Send change request
          </Button>
        </Row>
      );
    }
    if (isNonHeadProjectLead) {
      return (
        <Row>
          <Button
            variant="outline"
            disabled={action.busy}
            icon={<X size={16} color={palette.primary} />}
            onPress={close}
          >
            {completionReviewStatus === "requested" ? "Close" : "Cancel"}
          </Button>
          {completionReviewStatus !== "requested" && (
            <Button
              busy={action.busy}
              disabled={facts.loading || !canSubmitLeadReview}
              icon={<Send size={16} color={palette.onPrimary} />}
              onPress={() => void submitForCloseoutReview()}
            >
              Submit for Head review
            </Button>
          )}
        </Row>
      );
    }
    if (requiresHeadStage1Submit) {
      return (
        <Row>
          <Button
            variant="outline"
            disabled={action.busy}
            icon={<X size={16} color={palette.primary} />}
            onPress={close}
          >
            Cancel closeout
          </Button>
          <Button
            busy={action.busy}
            disabled={facts.loading || !canSubmitHeadStage1}
            icon={<Send size={16} color={palette.onPrimary} />}
            onPress={() => void submitForCloseoutReview()}
          >
            {`Submit for ${closeoutStage1Label}`}
          </Button>
        </Row>
      );
    }
    const closeoutActionBlockers = [
      ...(!ready(checks)
        ? (checks?.blockers ?? []).map((blocker) => blocker.detail || blocker.title)
        : []),
      ...(waitingOnCloseoutStage && closeoutStageWaitReason
        ? [closeoutStageWaitReason]
        : []),
    ];
    return (
      <ActionBlockerGroup
        actionLabel={archive ? "Archive project" : "Complete project"}
        blockers={closeoutActionBlockers}
        busy={facts.loading || action.busy}
        onRefresh={() => void reload()}
        refreshing={facts.loading}
      >
        <View style={{ gap: 8 }}>
        {headReviewingSubmission && (
          <Button
            variant="outline"
            disabled={action.busy}
            icon={<RotateCcw size={16} color={palette.primary} />}
            onPress={() => {
              setReturnMode(true);
              setReturnError(undefined);
            }}
          >
            Request changes
          </Button>
        )}
        <Row>
          <Button
            variant="outline"
            disabled={action.busy}
            icon={<X size={16} color={palette.primary} />}
            onPress={close}
          >
            Cancel closeout
          </Button>
          <Button
            busy={action.busy}
            disabled={
              facts.loading ||
              !isOfficeHead ||
              !ready(checks) ||
              waitingOnCloseoutStage
            }
            icon={
              archive ? (
                <Archive size={16} color={palette.onPrimary} />
              ) : (
                <Check size={16} color={palette.onPrimary} />
              )
            }
            onPress={() => void submitCompleteOrArchive()}
          >
            {archive
              ? "Confirm archive"
              : headReviewingSubmission
                ? "Approve & mark complete"
                : "Confirm completion"}
          </Button>
        </Row>
        </View>
      </ActionBlockerGroup>
    );
  };

  return (
    <Sheet
      actionError={action.error}
      open
      title={title}
      description={project.title}
      busy={action.busy}
      onClose={close}
      footer={renderFooter()}
    >
      {!archive && (
        <Notice>
          {isNonHeadProjectLead
            ? "As Project Lead, verify that all tasks, subtasks, and cash settlements are finished, then submit this project to the Office Head for final completion review."
            : headReviewingSubmission
              ? "Review the Project Lead's handover submission. Approving marks this project complete so archiving and sealing remain separate steps."
              : requiresHeadStage1Submit
                ? `Submit Project Closeout for ${closeoutStage1Label} first so the configured approval flow completes before marking this project complete.`
                : isUnfundedNoActivity
                  ? "This project operated without Office Budget funding or cash advances. Archiving and blockchain sealing remain separate steps."
                  : "All unused project funding must be manually returned to Office Budget before marking this project complete. Archiving and sealing remain separate steps."}
        </Notice>
      )}

      {isNonHeadProjectLead && unreturnedFundingBlocker && (
        <Notice tone="warning">
          {`Office Budget return pending Office Head closeout: ${formatPeso(
            unreturnedFundingBlocker.amount ??
              checks?.unreturnedProjectFunding ??
              0,
          )} in unused project funding remains. You can submit delivery handover once tasks and cash liquidations are settled; the Office Head returns unused funds before final completion.`}
        </Notice>
      )}

      {!archive && completionReviewStatus === "requested" && (
        <View style={{ gap: 10 }}>
          <ApprovalJourneyStrip
            entityType="project_closeout"
            entityId={project.id}
            entityTitle={project.title}
            compact
          />
          <View
            style={[
              styles.infoBox,
              {
                backgroundColor: insetSurface,
                borderColor: palette.border,
              },
            ]}
          >
            <View style={styles.infoHeader}>
              <ClipboardCheck size={15} color={palette.primary} />
              <Text style={[styles.infoTitle, { color: palette.text }]}>
                Submitted for project closeout approval
              </Text>
              {closeoutWf?.instanceId && (
                <ApprovalStageBadgeButton
                  entityType="project_closeout"
                  entityId={project.id}
                  entityTitle={project.title}
                  workflowState={closeoutWf}
                />
              )}
            </View>
            <Text style={[styles.infoMeta, { color: palette.mutedLabel }]}>
              Requested by{" "}
              {checks?.completionRequestedByName ||
                checks?.projectLeadName ||
                "Project Lead"}
              {checks?.completionRequestedAt
                ? ` · ${formatManilaDateTime(checks.completionRequestedAt)}`
                : ""}
            </Text>
            {!!checks?.completionRequestNote && (
              <Text style={[styles.infoBody, { color: palette.text }]}>
                Handover note: {checks.completionRequestNote}
              </Text>
            )}
          </View>
        </View>
      )}

      {!archive &&
        completionReviewStatus === "changes_requested" &&
        !!checks?.completionReviewFeedback && (
          <Notice tone="warning">
            {`Office Head requested changes (${
              checks.completionReviewedByName || "Office Head"
            }${
              checks.completionReviewedAt
                ? ` · ${formatManilaDateTime(checks.completionReviewedAt)}`
                : ""
            }): ${checks.completionReviewFeedback}`}
          </Notice>
        )}

      {waitingOnCloseoutStage && !!closeoutStageWaitReason && (
        <Notice tone="warning">{closeoutStageWaitReason}</Notice>
      )}

      {canActWorkflowDirectly && closeoutWf?.tokenId && closeoutWf.instanceId && (
        <WorkflowActionBar
          instanceId={closeoutWf.instanceId}
          tokenId={closeoutWf.tokenId}
          mode="decide"
          canReturn={closeoutWf.canReturn}
          canReject={wfCaps.allowRejection && closeoutWf.canReject}
          onCompleted={async () => {
            broadcastWorkflowDomainRefresh();
            await reload();
            await onSaved().catch(() => {});
            onClose();
          }}
        />
      )}

      {facts.error ? (
        <ErrorState error={facts.error} retry={() => void reload()} />
      ) : !checks ? (
        <Loading label="Checking project requirements" layout="verification" />
      ) : allChecksGreen ? (
        <Notice tone="success">
          {archive
            ? "The project is ready to archive."
            : isNonHeadProjectLead
              ? completionReviewStatus === "requested"
                ? "All work and settlement checks passed. Awaiting Office Head final completion approval."
                : "All work, subtask, and cash settlement checks passed. Ready to submit for Office Head completion review."
              : headReviewingSubmission
                ? "All completion checks passed and Project Lead handover is submitted."
                : requiresHeadStage1Submit
                  ? `All completion checks passed. Ready to submit for ${closeoutStage1Label}.`
                  : "All completion checks passed."}
        </Notice>
      ) : (
        displayedBlockers.map((blocker, index) => (
          <Card
            key={blocker.kind + ":" + blocker.id + ":" + index}
            title={blocker.title}
          >
            <Notice>{blocker.detail}</Notice>
            {typeof blocker.amount === "number" && (
              <LabelValue label="Amount" value={peso(blocker.amount)} />
            )}
            {(String(blocker.kind) === "funding" ||
              blocker.status === "unused_subtask_funding") && (
              <Button
                variant="outline"
                disabled={action.busy}
                icon={<Wallet size={16} color={palette.primary} />}
                onPress={onOpenFunding}
              >
                Open project funding
              </Button>
            )}
            {!!blocker.taskId && (
              <Button
                variant="outline"
                disabled={action.busy}
                icon={<ExternalLink size={16} color={palette.primary} />}
                onPress={() => {
                  onClose();
                  navigate({
                    name: "task",
                    id: blocker.taskId,
                    projectId: project.id,
                    workspaceId,
                    view:
                      blocker.kind === "cash" ||
                      blocker.status === "unused_subtask_funding"
                        ? "budget"
                        : "details",
                  });
                }}
              >
                Open task
              </Button>
            )}
          </Card>
        ))
      )}

      {checks && !allChecksGreen && !displayedBlockers.length && (
        <Notice>The project is not ready for this action.</Notice>
      )}

      {checks?.financialCloseoutSummary &&
        (!isNonHeadProjectLead ||
          toCentavos(checks.financialCloseoutSummary.unreturnedBalance) ===
            0) && (
          <ProjectFinancialCloseoutSummaryCard
            summary={checks.financialCloseoutSummary}
            mode={archive ? "archive" : "completion"}
          />
        )}

      {!archive && returnMode && headReviewingSubmission && (
        <Field
          label={`Changes requested for Project Lead (${returnFeedback.length.toLocaleString()} / ${MAX_RETURN_FEEDBACK.toLocaleString()})`}
          value={returnFeedback}
          onChangeText={(next) => {
            updateDraft({ returnFeedback: next });
            if (returnError && next.trim().length >= MIN_RETURN_FEEDBACK) {
              setReturnError(undefined);
            }
          }}
          maxLength={MAX_RETURN_FEEDBACK}
          editable={!action.busy}
          multiline
          placeholder="Explain what needs to be reviewed or corrected before completion (min 5 characters)."
          error={returnError}
        />
      )}

      {!returnMode &&
        !canActWorkflowDirectly &&
        (isOfficeHead ||
          (isNonHeadProjectLead && completionReviewStatus !== "requested")) && (
          <Field
            label={
              archive
                ? "Archive note (optional)"
                : isNonHeadProjectLead
                  ? "Handover summary for Office Head (optional)"
                  : "Completion note (optional)"
            }
            value={note}
            onChangeText={(next) => updateDraft({ note: next })}
            maxLength={2000}
            showCount
            editable={!action.busy}
            multiline
          />
        )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  infoBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  infoHeader: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  infoTitle: {
    fontSize: 13.5,
    fontWeight: "700",
    flexShrink: 1,
  },
  infoMeta: {
    fontSize: 12,
    lineHeight: 17,
  },
  infoBody: {
    fontSize: 12.5,
    lineHeight: 18,
  },
});
