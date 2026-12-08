import { useMemo, useRef, useState } from "react";
import { StyleSheet } from "react-native";
import ArrowRightLeft from "lucide-react-native/icons/arrow-right-left";
import Check from "lucide-react-native/icons/check";
import RotateCcw from "lucide-react-native/icons/rotate-ccw";
import X from "lucide-react-native/icons/x";
import {
  Button,
  Choice,
  DetailGroup,
  ErrorState,
  Field,
  LabelValue,
  MoneyField,
  Notice,
  Sheet,
  withOpacity,
} from "../../components/ui";
import { View } from "../../components/ui/Primitives";
import { Text } from "../../components/ui/Typography";
import { useAppearance, useTheme } from "../../components/ui/Appearance";
import { useToast } from "../../components/ui/Toast";
import { useAccountActionAccess } from "../../shared/AccountActionAccess";
import { confirmAction } from "../../shared/confirm";
import { useAction } from "../../shared/useAction";
import { PublicMessageError } from "../../shared/userMessages";
import {
  exceedsCentavos,
  formatPeso,
  fromCentavos,
  gtCentavos,
  toCentavos,
} from "../../../core/web/app/shared/currency";
import {
  buildUnifiedFundingOptions,
  fundingOptionKeyForAssignment,
  pickDefaultFundingOption,
  validateCashAssignmentAmount,
  type UnifiedFundingOption,
} from "../../../core/web/app/features/budget/selectors/workCashPools";
import {
  assignWorkCash,
  recallWorkCash,
} from "../../../core/web/app/features/budget/services/workCashAssignmentService";
import type {
  TaskCashPools,
  TaskFundingContext,
  WorkCashAssignment,
} from "../../../core/web/app/features/budget/types";

const TASK_SELF_VALUE = "__task__";
const MAX_NOTE_LENGTH = 200;

export interface AssignWorkCashSheetProps {
  actor: string;
  taskTitle: string;
  context: TaskFundingContext;
  pools: TaskCashPools;
  initialTarget?: { kind: "task" } | { kind: "subtask"; subtaskId: string };
  lockTarget?: boolean;
  onChanged: () => Promise<void>;
  onClose: () => void;
}

/**
 * Native bottom sheet for distributing released task cash (per source line)
 * or released office petty cash to the task itself or open subtasks, and for
 * editing/recalling active cash assignments (`assign_work_cash`, `recall_work_cash`).
 */
export function AssignWorkCashSheet({
  actor,
  taskTitle,
  context,
  pools,
  initialTarget,
  lockTarget = false,
  onChanged,
  onClose,
}: AssignWorkCashSheetProps) {
  const palette = useTheme();
  const { isDark } = useAppearance();
  const { toast } = useToast();
  const assertAccess = useAccountActionAccess();
  const action = useAction();

  const openSubtasks = useMemo(
    () => (context.subtaskBudgets ?? []).filter((row) => !row.finished),
    [context.subtaskBudgets],
  );

  const initialTargetKey =
    initialTarget?.kind === "subtask" ? initialTarget.subtaskId : TASK_SELF_VALUE;

  const [targetKey, setTargetKey] = useState<string>(initialTargetKey);
  const targetSubtaskId = targetKey === TASK_SELF_VALUE ? null : targetKey;

  const { allOptions } = useMemo(
    () =>
      buildUnifiedFundingOptions(
        { ...context, cashPools: pools },
        targetSubtaskId,
        { includeUnrequestedBudgetCap: false },
      ),
    [context, pools, targetSubtaskId],
  );

  const [selectedSourceKey, setSelectedSourceKey] = useState<string>(() => {
    const first = pickDefaultFundingOption(allOptions);
    return first?.key ?? "";
  });

  const selectedOption: UnifiedFundingOption | undefined = useMemo(() => {
    const exact = allOptions.find((opt) => opt.key === selectedSourceKey);
    return exact ?? pickDefaultFundingOption(allOptions);
  }, [allOptions, selectedSourceKey]);

  const [amount, setAmount] = useState<string>(() => {
    const first = pickDefaultFundingOption(allOptions);
    return first && gtCentavos(first.existingTargetAmount, 0)
      ? String(first.existingTargetAmount)
      : "";
  });
  const [note, setNote] = useState("");
  const [fieldError, setFieldError] = useState("");
  const attemptRef = useRef<{ signature: string; key: string } | undefined>(
    undefined,
  );

  const handleTargetChange = (nextTarget: string) => {
    setTargetKey(nextTarget);
    setFieldError("");
    action.clear();
    const nextSubtaskId = nextTarget === TASK_SELF_VALUE ? null : nextTarget;
    const nextGroups = buildUnifiedFundingOptions(
      { ...context, cashPools: pools },
      nextSubtaskId,
      { includeUnrequestedBudgetCap: false },
    );
    const keep = nextGroups.allOptions.find(
      (opt) => opt.key === selectedSourceKey,
    );
    const chosen = keep ?? pickDefaultFundingOption(nextGroups.allOptions);
    setSelectedSourceKey(chosen?.key ?? "");
    setAmount(
      chosen && gtCentavos(chosen.existingTargetAmount, 0)
        ? String(chosen.existingTargetAmount)
        : "",
    );
  };

  const handleSourceChange = (nextKey: string) => {
    setSelectedSourceKey(nextKey);
    setFieldError("");
    action.clear();
    const chosen = allOptions.find((opt) => opt.key === nextKey);
    setAmount(
      chosen && gtCentavos(chosen.existingTargetAmount, 0)
        ? String(chosen.existingTargetAmount)
        : "",
    );
  };

  const visibleAssignments = useMemo(() => {
    const active = pools.assignments.filter((item) => item.status === "active");
    if (lockTarget && targetSubtaskId) {
      return active.filter((item) => item.subtaskId === targetSubtaskId);
    }
    return active;
  }, [pools.assignments, lockTarget, targetSubtaskId]);

  const targetOptions = useMemo(
    () => [
      { value: TASK_SELF_VALUE, label: `${taskTitle || "This task"} (Task)` },
      ...openSubtasks.map((sub) => ({
        value: sub.id,
        label: sub.title,
      })),
    ],
    [taskTitle, openSubtasks],
  );

  const sourceOptions = useMemo(
    () =>
      allOptions.map((opt) => ({
        value: opt.key,
        label: opt.label,
        description: opt.subtitle,
      })),
    [allOptions],
  );

  const rawAmount = amount.trim();
  const liveValidation = rawAmount
    ? validateCashAssignmentAmount(rawAmount, selectedOption)
    : "";

  const handleEditAssignment = (assignment: WorkCashAssignment) => {
    setFieldError("");
    action.clear();
    if (!lockTarget) {
      setTargetKey(assignment.subtaskId || TASK_SELF_VALUE);
    }
    setSelectedSourceKey(fundingOptionKeyForAssignment(assignment));
    setAmount(String(assignment.amount));
    setNote(assignment.note || "");
  };

  const handleRecall = (assignment: WorkCashAssignment) => {
    void action.run(async () => {
      const confirmed = await confirmAction(
        "Return unused cash?",
        `Return ${formatPeso(assignment.unspentAmount)} in unused cash back to ${assignment.sourceLabel}?`,
        "Return unused",
      );
      if (!confirmed) return;
      assertAccess(actor);
      await recallWorkCash({
        assignmentId: assignment.id,
        taskId: assignment.taskId,
        subtaskId: assignment.subtaskId,
        reason: "Returned unspent cash back to unassigned pool",
      });
      await onChanged();
      toast(
        `Returned ${formatPeso(assignment.unspentAmount)} back to ${assignment.sourceLabel}.`,
        "success",
      );
    });
  };

  const handleSubmit = () => {
    if (!selectedOption || selectedOption.kind === "budget_cap") {
      setFieldError("Choose a released cash source first.");
      return;
    }
    const validationErr = validateCashAssignmentAmount(rawAmount, selectedOption);
    if (validationErr) {
      setFieldError(validationErr);
      return;
    }
    const enteredCents = toCentavos(Number(rawAmount));
    const numericAmount = fromCentavos(enteredCents);
    if (exceedsCentavos(numericAmount, selectedOption.maxForTarget)) {
      setFieldError(
        `Amount exceeds the ${formatPeso(selectedOption.maxForTarget)} available in ${selectedOption.label}.`,
      );
      return;
    }
    setFieldError("");

    const signature = JSON.stringify([
      targetSubtaskId,
      selectedOption.key,
      numericAmount,
      note.trim(),
    ]);
    if (attemptRef.current?.signature !== signature) {
      attemptRef.current = { signature, key: crypto.randomUUID() };
    }

    void action.run(async () => {
      assertAccess(actor);
      if (!selectedOption || selectedOption.kind === "budget_cap") {
        throw new PublicMessageError("Choose a released cash source first.");
      }
      await assignWorkCash({
        taskId: context.taskId,
        subtaskId: targetSubtaskId,
        sourceKind: selectedOption.kind,
        sourceRequestId: selectedOption.sourceId,
        allocationLineId: selectedOption.allocationLineId ?? null,
        amount: numericAmount,
        note: note.trim(),
        idempotencyKey: attemptRef.current!.key,
      });
      attemptRef.current = undefined;
      await onChanged();
      toast("Cash assignment saved.", "success");
      setAmount("");
      setNote("");
      onClose();
    });
  };

  const close = () => {
    if (action.busy) return;
    action.clear();
    onClose();
  };

  const insetSurface = isDark
    ? withOpacity(palette.background, 0.72)
    : "#f7f9fd";

  return (
    <Sheet
      open
      title="Assign cash on hand"
      description={taskTitle || "Work cash distribution"}
      busy={action.busy}
      onClose={close}
      footer={
        <View style={s.footerActions}>
          <Button
            icon={<Check size={15} color={palette.onPrimary} />}
            busy={action.busy}
            disabled={
              action.busy ||
              allOptions.length === 0 ||
              !selectedOption ||
              !rawAmount ||
              Boolean(liveValidation)
            }
            onPress={handleSubmit}
          >
            {selectedOption?.existingAssignmentId
              ? "Update cash assignment"
              : "Assign cash"}
          </Button>
          <Button
            variant="outline"
            icon={<X size={15} color={palette.primary} />}
            disabled={action.busy}
            onPress={close}
          >
            Close
          </Button>
        </View>
      }
    >
      {allOptions.length === 0 ? (
        <Notice tone="warning">
          No acknowledged released task cash or revolving petty cash is currently
          available in your custody to assign.
        </Notice>
      ) : (
        <>
          <Choice
            label="Assign to"
            required
            disabled={lockTarget || action.busy}
            searchable={targetOptions.length > 5}
            value={targetKey}
            options={targetOptions}
            onChange={handleTargetChange}
          />

          <Choice
            label="Released cash source"
            required
            disabled={action.busy}
            searchable={sourceOptions.length > 5}
            value={selectedOption?.key ?? ""}
            options={sourceOptions}
            onChange={handleSourceChange}
          />

          {selectedOption && (
            <DetailGroup>
              <LabelValue
                label="Available for target"
                value={formatPeso(selectedOption.maxForTarget)}
                tone="success"
              />
              {gtCentavos(selectedOption.existingTargetAmount, 0) && (
                <LabelValue
                  label="Currently assigned"
                  value={formatPeso(selectedOption.existingTargetAmount)}
                />
              )}
              {gtCentavos(selectedOption.minForTarget, 0) && (
                <LabelValue
                  label="Minimum (logged receipts)"
                  value={formatPeso(selectedOption.minForTarget)}
                  tone="warning"
                />
              )}
            </DetailGroup>
          )}

          <MoneyField
            label="Amount (PHP)"
            required
            disabled={action.busy}
            value={amount}
            max={selectedOption?.maxForTarget}
            ceilingLabel={
              selectedOption
                ? `Max available: ${formatPeso(selectedOption.maxForTarget)}`
                : undefined
            }
            onChangeText={(cleaned) => {
              setAmount(cleaned);
              if (fieldError) setFieldError("");
            }}
            placeholder={
              selectedOption
                ? `Up to ${formatPeso(selectedOption.maxForTarget)}`
                : "0.00"
            }
            error={fieldError || liveValidation || undefined}
          />

          <Field
            label="Distribution note (optional)"
            editable={!action.busy}
            maxLength={MAX_NOTE_LENGTH}
            showCount
            value={note}
            onChangeText={(next) => setNote(next.slice(0, MAX_NOTE_LENGTH))}
            placeholder="e.g. Printing materials and venue tarpaulin"
          />
        </>
      )}

      {!!action.error && <ErrorState context="action" error={action.error} />}

      {visibleAssignments.length > 0 && (
        <View style={s.activeSection}>
          <View style={s.activeHeader}>
            <ArrowRightLeft size={14} color={palette.primary} />
            <Text style={[s.activeTitle, { color: palette.text }]}>
              Active cash assignments ({visibleAssignments.length})
            </Text>
          </View>
          {visibleAssignments.map((assignment) => {
            const editable = ["open", "changes_requested"].includes(
              assignment.receiptReviewStatus ?? "open",
            );
            return (
              <View
                key={assignment.id}
                style={[
                  s.assignmentRow,
                  {
                    backgroundColor: insetSurface,
                    borderColor: palette.border,
                  },
                ]}
              >
                <Text style={[s.assignmentTitle, { color: palette.text }]}>
                  {assignment.subtaskId
                    ? assignment.subtaskTitle || "Subtask"
                    : `${taskTitle || "This task"} (Task)`}
                </Text>
                <Text
                  style={[s.assignmentSub, { color: palette.mutedLabel }]}
                >
                  {assignment.sourceLabel} · Assigned{" "}
                  {formatPeso(assignment.amount)} · Left{" "}
                  {formatPeso(assignment.unspentAmount)}
                </Text>
                {editable && (
                  <View style={s.rowActions}>
                    <Button
                      variant="outline"
                      disabled={action.busy}
                      onPress={() => handleEditAssignment(assignment)}
                    >
                      Edit
                    </Button>
                    {assignment.canRecall &&
                      gtCentavos(assignment.unspentAmount, 0) && (
                        <Button
                          variant="outline"
                          icon={<RotateCcw size={14} color={palette.primary} />}
                          disabled={action.busy}
                          onPress={() => handleRecall(assignment)}
                        >
                          Return unused
                        </Button>
                      )}
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}
    </Sheet>
  );
}

const s = StyleSheet.create({
  footerActions: {
    gap: 8,
  },
  activeSection: {
    gap: 8,
    marginTop: 6,
  },
  activeHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  activeTitle: {
    fontSize: 13,
    fontWeight: "700",
  },
  assignmentRow: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  assignmentTitle: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  assignmentSub: {
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  rowActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 2,
  },
});
