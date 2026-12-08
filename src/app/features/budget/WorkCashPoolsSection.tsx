import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import ArrowRightLeft from "lucide-react-native/icons/arrow-right-left";
import Banknote from "lucide-react-native/icons/banknote";
import Check from "lucide-react-native/icons/check";
import ExternalLink from "lucide-react-native/icons/external-link";
import Plus from "lucide-react-native/icons/plus";
import ReceiptText from "lucide-react-native/icons/receipt-text";
import RotateCcw from "lucide-react-native/icons/rotate-ccw";
import X from "lucide-react-native/icons/x";
import {
  Button,
  Card,
  DetailGroup,
  ErrorState,
  LabelValue,
  Notice,
  Sheet,
  withOpacity,
} from "../../components/ui";
import { View } from "../../components/ui/Primitives";
import { Text } from "../../components/ui/Typography";
import { useAppearance, useTheme } from "../../components/ui/Appearance";
import { useToast } from "../../components/ui/Toast";
import { useAccountActionAccess } from "../../shared/AccountActionAccess";
import { useAction } from "../../shared/useAction";
import { openFileUrl } from "../../../platform/files";
import {
  formatPeso,
  gtCentavos,
  sumCentavos,
} from "../../../core/web/app/shared/currency";
import {
  createAssignmentReceiptSignedUrl,
  deleteAssignmentReceipt,
  recallWorkCash,
  submitSubtaskCashClearance,
} from "../../../core/web/app/features/budget/services/workCashAssignmentService";
import type {
  TaskCashPools,
  TaskFundingContext,
  WorkCashAssignment,
} from "../../../core/web/app/features/budget/types";
import { AssignWorkCashSheet } from "./AssignWorkCashSheet";
import { AssignmentReceiptSheet } from "./AssignmentReceiptSheet";

type PendingConfirm =
  | { kind: "recall"; assignment: WorkCashAssignment }
  | { kind: "submit"; assignment: WorkCashAssignment }
  | {
      kind: "delete_receipt";
      assignment: WorkCashAssignment;
      receiptId: string;
      vendor: string;
      filePath: string;
    };

export interface WorkCashPoolsSectionProps {
  actor: string;
  orgId: string;
  taskTitle: string;
  subtaskId?: string;
  context: TaskFundingContext;
  pools: TaskCashPools;
  readOnly: boolean;
  workFinished: boolean;
  completionSubmitted: boolean;
  externalAssignSubtaskId?: string | null;
  onClearExternalAssign?: () => void;
  onChanged: () => Promise<void>;
}

/**
 * Native display & action surface for per-source-line distributed work cash
 * pools (`work_cash_assignments`): Task cash on hand pool balances,
 * Assign/Adjust cash, Log assignment receipt, Submit to Accounting, Recall
 * unused cash, and receipt attachment inspection/removal.
 */
export function WorkCashPoolsSection({
  actor,
  orgId,
  taskTitle,
  subtaskId,
  context,
  pools,
  readOnly,
  workFinished,
  completionSubmitted,
  externalAssignSubtaskId,
  onClearExternalAssign,
  onChanged,
}: WorkCashPoolsSectionProps) {
  const palette = useTheme();
  const { isDark } = useAppearance();
  const { toast } = useToast();
  const assertAccess = useAccountActionAccess();
  const action = useAction();

  const [assignOpen, setAssignOpen] = useState(false);
  const [assignTarget, setAssignTarget] = useState<
    { kind: "task" } | { kind: "subtask"; subtaskId: string } | undefined
  >(undefined);
  const [receiptTarget, setReceiptTarget] = useState<WorkCashAssignment | null>(
    null,
  );
  const [confirmState, setConfirmState] = useState<PendingConfirm | null>(null);

  useEffect(() => {
    if (externalAssignSubtaskId) {
      setAssignTarget({ kind: "subtask", subtaskId: externalAssignSubtaskId });
      setAssignOpen(true);
    }
  }, [externalAssignSubtaskId]);

  const isTaskLeader = Boolean(actor && actor === context.taskLeaderId);

  const activeAssignments = useMemo(
    () =>
      pools.assignments.filter(
        (item) =>
          item.status === "active" &&
          (subtaskId ? item.subtaskId === subtaskId : true),
      ),
    [pools.assignments, subtaskId],
  );

  const hasAssignablePool =
    pools.taskCashReleases.some(
      (pool) => pool.isCurrentHolder && pool.acknowledged,
    ) || pools.officePettyCashReleases.some((pool) => pool.isCurrentHolder);

  const canAssignMoney = Boolean(
    !readOnly &&
      !workFinished &&
      isTaskLeader &&
      (pools.canAssignCash || context.canManageDistribution) &&
      (hasAssignablePool || activeAssignments.length > 0),
  );

  const releasedByAllocationLine = useMemo(() => {
    const map = new Map<
      string,
      { name: string; released: number; unassigned: number }
    >();
    for (const rel of pools.taskCashReleases) {
      if (!rel.acknowledged) continue;
      for (const fl of rel.fundingLines) {
        if (!fl.allocationLineId) continue;
        const prev = map.get(fl.allocationLineId);
        const lineUnassigned = fl.unassignedAmount ?? fl.amount;
        map.set(fl.allocationLineId, {
          name: fl.sourceName || prev?.name || "Approved source",
          released: sumCentavos([prev?.released ?? 0, fl.amount]),
          unassigned: sumCentavos([prev?.unassigned ?? 0, lineUnassigned]),
        });
      }
    }
    return Array.from(map.entries());
  }, [pools.taskCashReleases]);

  const showPoolTotals =
    !subtaskId &&
    (gtCentavos(pools.totals.cashOnHandTask, 0) ||
      gtCentavos(pools.totals.officePettyCashOnHand, 0) ||
      gtCentavos(pools.totals.officePettyCashAssigned, 0));

  if (!showPoolTotals && activeAssignments.length === 0 && !canAssignMoney) {
    return null;
  }

  const insetSurface = isDark
    ? withOpacity(palette.background, 0.72)
    : "#f7f9fd";

  const openAssignSheet = (
    target?: { kind: "task" } | { kind: "subtask"; subtaskId: string },
  ) => {
    action.clear();
    setAssignTarget(
      target ??
        (subtaskId ? { kind: "subtask", subtaskId } : { kind: "task" }),
    );
    setAssignOpen(true);
  };

  const closeAssignSheet = () => {
    setAssignOpen(false);
    setAssignTarget(undefined);
    onClearExternalAssign?.();
  };

  const runConfirmed = () => {
    if (!confirmState) return;
    const current = confirmState;
    void action.run(async () => {
      assertAccess(actor);
      if (current.kind === "recall") {
        await recallWorkCash({
          assignmentId: current.assignment.id,
          taskId: current.assignment.taskId,
          subtaskId: current.assignment.subtaskId,
          reason: "Returned unspent cash back to unassigned cash pool",
        });
        await onChanged();
        toast("Unused cash returned to pool.", "success");
      } else if (current.kind === "submit") {
        await submitSubtaskCashClearance({
          taskId: current.assignment.taskId,
          subtaskId: current.assignment.subtaskId ?? null,
        });
        await onChanged();
        toast(
          current.assignment.receipts.length > 0
            ? "Receipts submitted to Accounting."
            : "Unused cash returned to pool.",
          "success",
        );
      } else {
        await deleteAssignmentReceipt({
          receiptId: current.receiptId,
          sourceKind: current.assignment.sourceKind,
          filePath: current.filePath,
          taskId: current.assignment.taskId,
          subtaskId: current.assignment.subtaskId,
        });
        await onChanged();
        toast("Receipt removed.", "success");
      }
      setConfirmState(null);
    });
  };

  const openReceiptAttachment = (
    assignment: WorkCashAssignment,
    filePath: string,
  ) => {
    if (!filePath) return;
    void action.run(async () => {
      await openFileUrl(() =>
        createAssignmentReceiptSignedUrl(assignment.sourceKind, filePath),
      );
    });
  };

  const reviewBadgeMeta = (
    status: WorkCashAssignment["receiptReviewStatus"],
  ) => {
    switch (status) {
      case "pending_accounting":
        return {
          label: "Pending Accounting",
          bg: palette.warningSoft,
          fg: palette.warning,
        };
      case "approved":
        return {
          label: "Approved by Accounting",
          bg: palette.successSoft,
          fg: palette.success,
        };
      case "changes_requested":
        return {
          label: "Corrections needed",
          bg: palette.dangerSoft,
          fg: palette.danger,
        };
      default:
        return null;
    }
  };

  return (
    <>
      <Card
        flat
        title={subtaskId ? "Assigned cash on hand" : "Cash on hand pools"}
        icon={
          subtaskId ? (
            <Banknote size={15} color={palette.primary} />
          ) : (
            <ArrowRightLeft size={15} color={palette.primary} />
          )
        }
        badge={
          activeAssignments.length > 0
            ? `${activeAssignments.length} active`
            : undefined
        }
      >
        {showPoolTotals && (
          <DetailGroup>
            {gtCentavos(pools.totals.cashOnHandTask, 0) && (
              <>
                <LabelValue
                  label="Released task cash on hand"
                  value={formatPeso(pools.totals.cashOnHandTask)}
                />
                <LabelValue
                  label="Assigned to work"
                  value={formatPeso(pools.totals.cashOnHandAssigned)}
                />
                <LabelValue
                  label="Unassigned cash free"
                  value={formatPeso(pools.totals.cashOnHandUnassigned)}
                  tone={
                    gtCentavos(pools.totals.cashOnHandUnassigned, 0)
                      ? "success"
                      : "neutral"
                  }
                />
              </>
            )}
            {gtCentavos(pools.totals.officePettyCashOnHand, 0) && (
              <LabelValue
                label="Revolving petty cash on hand"
                value={formatPeso(pools.totals.officePettyCashOnHand)}
              />
            )}
            {releasedByAllocationLine.map(([lineId, line]) => (
              <LabelValue
                key={lineId}
                label={`${line.name} (free / released)`}
                value={`${formatPeso(line.unassigned)} / ${formatPeso(line.released)}`}
              />
            ))}
          </DetailGroup>
        )}

        {canAssignMoney && (
          <Button
            variant="outline"
            icon={<Plus size={15} color={palette.primary} />}
            disabled={action.busy}
            onPress={() => openAssignSheet()}
          >
            Assign cash on hand
          </Button>
        )}

        {!!action.error && !confirmState && (
          <ErrorState context="action" error={action.error} />
        )}

        {activeAssignments.length > 0 && (
          <View style={s.list}>
            {activeAssignments.map((assignment) => {
              const reviewStatus = assignment.receiptReviewStatus ?? "open";
              const reviewBadge = reviewBadgeMeta(reviewStatus);
              const editableStatus = ["open", "changes_requested"].includes(
                reviewStatus,
              );
              const canAddReceipt =
                !readOnly &&
                completionSubmitted &&
                assignment.canLogReceipt &&
                gtCentavos(assignment.unspentAmount, 0) &&
                editableStatus;
              const canSubmitDirect =
                !readOnly &&
                completionSubmitted &&
                (Boolean(assignment.subtaskId) ||
                  assignment.sourceKind === "office_petty_cash") &&
                editableStatus &&
                (assignment.canLogReceipt || isTaskLeader);
              const canRecall =
                !readOnly &&
                assignment.canRecall &&
                editableStatus &&
                gtCentavos(assignment.unspentAmount, 0) &&
                !canSubmitDirect;

              return (
                <View
                  key={assignment.id}
                  style={[
                    s.assignmentCard,
                    {
                      backgroundColor: insetSurface,
                      borderColor: palette.border,
                    },
                  ]}
                >
                  <View style={s.topRow}>
                    <Text
                      accessibilityRole="header"
                      style={[s.assignmentTitle, { color: palette.text }]}
                    >
                      {assignment.subtaskId
                        ? assignment.subtaskTitle || "Subtask"
                        : `${taskTitle || "This task"} (Task)`}
                    </Text>
                    <View style={s.badges}>
                      {reviewBadge && (
                        <View
                          style={[
                            s.pill,
                            {
                              backgroundColor: reviewBadge.bg,
                              borderColor: withOpacity(reviewBadge.fg, 0.28),
                            },
                          ]}
                        >
                          <Text
                            style={[s.pillText, { color: reviewBadge.fg }]}
                          >
                            {reviewBadge.label}
                          </Text>
                        </View>
                      )}
                      <View
                        style={[
                          s.pill,
                          {
                            backgroundColor:
                              assignment.sourceKind === "office_petty_cash"
                                ? palette.blueSoft
                                : palette.successSoft,
                            borderColor: withOpacity(
                              assignment.sourceKind === "office_petty_cash"
                                ? palette.blue
                                : palette.success,
                              0.28,
                            ),
                          },
                        ]}
                      >
                        <Text
                          style={[
                            s.pillText,
                            {
                              color:
                                assignment.sourceKind === "office_petty_cash"
                                  ? palette.blue
                                  : palette.success,
                            },
                          ]}
                        >
                          {assignment.sourceLabel}
                        </Text>
                      </View>
                    </View>
                  </View>

                  <DetailGroup inset={false}>
                    <LabelValue
                      label="Assigned"
                      value={formatPeso(assignment.amount)}
                    />
                    <LabelValue
                      label="Spent"
                      value={formatPeso(assignment.recordedSpent)}
                    />
                    <LabelValue
                      label="Left"
                      value={formatPeso(assignment.unspentAmount)}
                      tone={
                        gtCentavos(assignment.unspentAmount, 0)
                          ? "success"
                          : "neutral"
                      }
                    />
                    {gtCentavos(assignment.returnedToPoolAmount ?? 0, 0) && (
                      <LabelValue
                        label="Returned to pool"
                        value={formatPeso(assignment.returnedToPoolAmount || 0)}
                        tone="success"
                      />
                    )}
                    {!!assignment.note && (
                      <LabelValue label="Note" value={assignment.note} />
                    )}
                  </DetailGroup>

                  {reviewStatus === "changes_requested" &&
                    !!assignment.accountingDecisionReason && (
                      <Notice tone="danger">
                        Accounting feedback: {assignment.accountingDecisionReason}
                      </Notice>
                    )}

                  {!completionSubmitted && !workFinished && (
                    <Notice tone="neutral">
                      Submit work for review when done to unlock receipt logging
                      and unused cash return.
                    </Notice>
                  )}

                  {(canAddReceipt ||
                    canSubmitDirect ||
                    (canAssignMoney && editableStatus) ||
                    canRecall) && (
                    <View style={s.actionButtons}>
                      {canAddReceipt && (
                        <Button
                          icon={
                            <ReceiptText size={15} color={palette.onPrimary} />
                          }
                          disabled={action.busy}
                          onPress={() => setReceiptTarget(assignment)}
                        >
                          {assignment.receipts.length > 0
                            ? "Add another receipt"
                            : "Log receipt"}
                        </Button>
                      )}
                      {canSubmitDirect && (
                        <Button
                          variant={
                            assignment.receipts.length > 0
                              ? "primary"
                              : "outline"
                          }
                          icon={
                            <Check
                              size={15}
                              color={
                                assignment.receipts.length > 0
                                  ? palette.onPrimary
                                  : palette.primary
                              }
                            />
                          }
                          disabled={action.busy}
                          onPress={() =>
                            setConfirmState({ kind: "submit", assignment })
                          }
                        >
                          {assignment.receipts.length > 0
                            ? gtCentavos(assignment.unspentAmount, 0)
                              ? `Send to Accounting & return ${formatPeso(assignment.unspentAmount)}`
                              : "Send receipts to Accounting"
                            : `Return unused ${formatPeso(assignment.unspentAmount)} (₱0 spent)`}
                        </Button>
                      )}
                      {canAssignMoney && editableStatus && (
                        <Button
                          variant="outline"
                          disabled={action.busy}
                          onPress={() =>
                            openAssignSheet(
                              assignment.subtaskId
                                ? {
                                    kind: "subtask",
                                    subtaskId: assignment.subtaskId,
                                  }
                                : { kind: "task" },
                            )
                          }
                        >
                          Adjust cash
                        </Button>
                      )}
                      {canRecall && (
                        <Button
                          variant="outline"
                          icon={<RotateCcw size={15} color={palette.primary} />}
                          disabled={action.busy}
                          onPress={() =>
                            setConfirmState({ kind: "recall", assignment })
                          }
                        >
                          Return unused
                        </Button>
                      )}
                    </View>
                  )}

                  {assignment.receipts.length > 0 && (
                    <View style={s.receiptList}>
                      {assignment.receipts.map((rcpt) => (
                        <View
                          key={rcpt.id}
                          style={[
                            s.receiptRow,
                            {
                              backgroundColor: palette.surface,
                              borderColor: palette.border,
                            },
                          ]}
                        >
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Open receipt from ${rcpt.vendor || "vendor"}`}
                            disabled={action.busy || !rcpt.filePath}
                            onPress={() =>
                              openReceiptAttachment(assignment, rcpt.filePath)
                            }
                            style={s.receiptOpen}
                          >
                            <ReceiptText size={13} color={palette.primary} />
                            <Text
                              style={[s.receiptLabel, { color: palette.text }]}
                              numberOfLines={1}
                            >
                              {rcpt.vendor} · {formatPeso(rcpt.amount)}
                            </Text>
                            <ExternalLink size={12} color={palette.primary} />
                          </Pressable>
                          {rcpt.canDelete && !rcpt.locked && !readOnly && (
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Remove receipt from ${rcpt.vendor || "vendor"}`}
                              disabled={action.busy}
                              onPress={() =>
                                setConfirmState({
                                  kind: "delete_receipt",
                                  assignment,
                                  receiptId: rcpt.id,
                                  vendor: rcpt.vendor || "receipt",
                                  filePath: rcpt.filePath,
                                })
                              }
                              style={s.removeReceiptBtn}
                            >
                              <X size={14} color={palette.danger} />
                            </Pressable>
                          )}
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        )}
      </Card>

      {assignOpen && (
        <AssignWorkCashSheet
          actor={actor}
          taskTitle={taskTitle}
          context={context}
          pools={pools}
          initialTarget={assignTarget}
          lockTarget={Boolean(subtaskId)}
          onChanged={onChanged}
          onClose={closeAssignSheet}
        />
      )}

      {receiptTarget && (
        <AssignmentReceiptSheet
          actor={actor}
          orgId={orgId}
          assignment={receiptTarget}
          workTitle={
            receiptTarget.subtaskId
              ? receiptTarget.subtaskTitle || "Subtask"
              : taskTitle || "Task"
          }
          onSaved={onChanged}
          onClose={() => setReceiptTarget(null)}
        />
      )}

      {confirmState && (
        <Sheet
          open
          title={
            confirmState.kind === "delete_receipt"
              ? "Remove logged receipt?"
              : confirmState.kind === "recall"
                ? "Return unused cash?"
                : confirmState.assignment.receipts.length > 0
                  ? "Submit receipts to Accounting?"
                  : "Return unused cash?"
          }
          description={confirmState.assignment.sourceLabel}
          busy={action.busy}
          onClose={() => {
            if (!action.busy) {
              action.clear();
              setConfirmState(null);
            }
          }}
          footer={
            <View style={s.confirmFooter}>
              <Button
                variant={
                  confirmState.kind === "delete_receipt" ? "danger" : "primary"
                }
                busy={action.busy}
                onPress={runConfirmed}
              >
                {confirmState.kind === "delete_receipt"
                  ? "Remove receipt"
                  : confirmState.kind === "recall"
                    ? "Confirm return"
                    : confirmState.assignment.receipts.length > 0
                      ? "Confirm submission"
                      : "Confirm return"}
              </Button>
              <Button
                variant="outline"
                disabled={action.busy}
                onPress={() => {
                  action.clear();
                  setConfirmState(null);
                }}
              >
                Cancel
              </Button>
            </View>
          }
        >
          <Notice
            tone={confirmState.kind === "delete_receipt" ? "warning" : "info"}
          >
            {confirmState.kind === "delete_receipt"
              ? `Remove the receipt from ${confirmState.vendor} and delete its uploaded attachment from this assignment?`
              : confirmState.kind === "recall"
                ? `Return ${formatPeso(confirmState.assignment.unspentAmount)} in unused cash back to the unassigned cash pool?`
                : confirmState.assignment.receipts.length > 0
                  ? gtCentavos(confirmState.assignment.unspentAmount, 0)
                    ? `Submit logged receipts to Accounting for independent review and return ${formatPeso(confirmState.assignment.unspentAmount)} in unused cash to the pool.`
                    : "Submit logged receipts to Accounting for independent review."
                  : `Return ${formatPeso(confirmState.assignment.unspentAmount)} in unused cash to the pool with ₱0.00 spent.`}
          </Notice>
          {!!action.error && <ErrorState context="action" error={action.error} />}
        </Sheet>
      )}
    </>
  );
}

const s = StyleSheet.create({
  list: {
    gap: 10,
  },
  assignmentCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  topRow: {
    gap: 6,
  },
  assignmentTitle: {
    fontSize: 15,
    fontWeight: "700",
  },
  badges: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  pill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  pillText: {
    fontSize: 11,
    fontWeight: "700",
  },
  actionButtons: {
    gap: 8,
  },
  receiptList: {
    gap: 6,
  },
  receiptRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  receiptOpen: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  receiptLabel: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  removeReceiptBtn: {
    padding: 4,
  },
  confirmFooter: {
    gap: 8,
  },
});
