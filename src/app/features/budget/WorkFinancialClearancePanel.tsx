import { View } from "react-native";
import { Button, Card, ErrorState, Notice, space } from "../../components/ui";
import { useAuth } from "../authentication";
import { useFacts } from "../../shared/useFacts";
import { useAction } from "../../shared/useAction";
import { useToast } from "../../components/ui/Toast";
import { saveSharedWork } from "../../shared/sharedWorkRequest";
import { draftStore } from "../../../platform/draftStore";
import { confirmAction } from "../../shared/confirm";
import { nativeWindow } from "../../../platform/webRuntime";
import { PublicMessageError } from "../../shared/userMessages";
import {
  ApprovalJourneyStrip,
  useEntityApprovalJourney,
  type WorkflowFinancialSettlementSummary,
} from "../workflows";
import {
  fetchWorkFinancialClearance,
  verifySavedCompletion,
  type WorkFinancialClearance,
} from "./workFinancialClearance";
import { useCashRequestUpdates } from "./useCashRequestUpdates";

export function WorkFinancialClearancePanel({
  root,
  node,
  entityTitle,
  readOnly,
  onSaved,
}: {
  root: string;
  node?: string;
  entityTitle?: string;
  readOnly: boolean;
  onSaved: () => Promise<void>;
}) {
  const { profile } = useAuth();
  const actor = profile?.id;
  const action = useAction();
  const { toast } = useToast();
  const entityType = node ? "subtask_submission" : "task_submission";
  const entityId = node ?? root;
  const scope = `finalize-clearance:${root}:${node ?? "task"}`;

  const facts = useFacts(
    `work-financial-clearance:${actor}:${root}:${node ?? ""}`,
    () => fetchWorkFinancialClearance(root, node),
    !!actor,
  );
  const recovery = useFacts(
    `clearance-recovery:${actor}:${scope}`,
    async () =>
      verifySavedCompletion(await draftStore.get(actor!, scope), root, node),
    !!actor,
  );
  const journeyFacts = useEntityApprovalJourney(
    entityType,
    entityId,
    !!actor,
  );

  useCashRequestUpdates(root, !!actor, facts.refresh, node, false, true);

  const current = facts.error || facts.loading ? undefined : facts.data;
  const journey = journeyFacts.journey;
  const isSubmittedOrAccepted = Boolean(
    current?.workAccepted || current?.completionSubmitted || journey,
  );

  if (!facts.error && !recovery.error && !isSubmittedOrAccepted && !recovery.data)
    return null;

  // Only show Accounting settlement when funding or petty cash actually exists
  // on this task/subtask — unfunded work displays clean "Approval progress" only.
  const hasFinancialActivity = Boolean(
    current?.hasFinancialActivity === true ||
      current?.cashOutstanding ||
      (current?.financeState &&
        current.financeState !== "not_applicable" &&
        current.financeState !== "cleared") ||
      (current?.hasFinancialActivity === undefined &&
        current?.financeState === "cleared"),
  );

  const financeState: WorkflowFinancialSettlementSummary["state"] =
    !hasFinancialActivity
      ? "not_applicable"
      : current?.completed
        ? "cleared"
        : (current?.financeState ??
          (current?.cashOutstanding ? "awaiting_receipts" : "cleared"));

  const financialSettlement: WorkflowFinancialSettlementSummary | null =
    hasFinancialActivity
      ? {
          hasFinancialActivity: true,
          state: financeState,
          message:
            current?.financeMessage ??
            (current?.cashOutstanding
              ? node
                ? "Submit receipts in Funding details so Accounting can review and approve this subtask's spending."
                : "Submit receipts and any unused cash return in Task funding so Accounting can settle the released cash."
              : "All cash and receipts cleared."),
        }
      : null;

  const finalizeButton =
    !readOnly && ((current?.canFinalize && !current?.completed) || recovery.data) ? (
      <Button
        busy={action.busy}
        disabled={
          facts.loading ||
          !!facts.error ||
          recovery.loading ||
          !!recovery.error
        }
        onPress={() =>
          void action
            .run(async () => {
              if (!actor) throw new PublicMessageError("Sign in again.");
              const fresh = await fetchWorkFinancialClearance(root, node);
              if (!recovery.data && !fresh.canFinalize)
                throw new PublicMessageError(
                  "Financial clearance or your authority changed. Refresh this work.",
                );
              if (
                !recovery.data &&
                !(await confirmAction(
                  "Mark this work complete?",
                  hasFinancialActivity
                    ? "Work acceptance and financial clearance will be checked again. Unused funding stays with this project."
                    : "Work approval will be checked again before marking this item complete.",
                  "Mark as complete",
                ))
              )
                return;
              await saveSharedWork<WorkFinancialClearance>(
                actor,
                scope,
                "finalize_cleared_work",
                recovery.data ?? {
                  id: crypto.randomUUID(),
                  args: { p_root: root, p_node: node ?? null },
                },
                (value): value is WorkFinancialClearance =>
                  !!value &&
                  typeof value === "object" &&
                  "rootId" in value &&
                  value.rootId === root &&
                  "nodeId" in value &&
                  value.nodeId === (node ?? null) &&
                  "completed" in value &&
                  value.completed === true,
                !!recovery.data,
              );
              toast("Work completed.", "success");
              nativeWindow.dispatchEvent({ type: "eflow:work-updated" });
              nativeWindow.dispatchEvent({ type: "eflow:finance-updated" });
              await Promise.all([
                facts.refresh(),
                recovery.refresh(),
                journeyFacts.refresh(),
                onSaved(),
              ]);
            })
            .then((success) => {
              if (!success) void recovery.refresh();
            })
        }
      >
        {recovery.data ? "Check saved completion" : "Mark as complete"}
      </Button>
    ) : null;

  // Dynamic scalable approval card when a published workflow instance exists.
  if (journey && !facts.error) {
    return (
      <View style={{ gap: space.sm }}>
        <ApprovalJourneyStrip
          entityType={entityType}
          entityId={entityId}
          entityTitle={entityTitle || journey.entityTitle}
          journey={journey}
          financialSettlement={financialSettlement}
        />
        {!!action.error && <ErrorState context="action" error={action.error} />}
        {!!recovery.error && (
          <ErrorState
            error={recovery.error}
            retry={() => void recovery.refresh()}
          />
        )}
        {finalizeButton}
      </View>
    );
  }

  const explicitlyUnfunded =
    current?.hasFinancialActivity === false && !current?.cashOutstanding;

  return (
    <Card
      title={explicitlyUnfunded ? "Completion status" : "Financial clearance"}
    >
      {!!action.error && <ErrorState context="action" error={action.error} />}
      {facts.error ? (
        <ErrorState error={facts.error} retry={() => void facts.refresh()} />
      ) : (
        <Notice tone={current?.cashOutstanding ? "warning" : "info"}>
          {current?.completed
            ? "Completion confirmed."
            : current?.cashOutstanding
              ? "Work accepted. Required receipts, cash returns and settlement must be cleared before completion."
              : explicitlyUnfunded
                ? "Work accepted. The authorized lead can mark this work complete."
                : "Work accepted and financial clearance confirmed. The authorized lead can mark this work complete."}
        </Notice>
      )}
      {!!recovery.error && (
        <ErrorState
          error={recovery.error}
          retry={() => void recovery.refresh()}
        />
      )}
      {finalizeButton}
    </Card>
  );
}
