import { useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import Check from "lucide-react-native/icons/check";
import ExternalLink from "lucide-react-native/icons/external-link";
import FileText from "lucide-react-native/icons/file-text";
import ImageIcon from "lucide-react-native/icons/image";
import ReceiptText from "lucide-react-native/icons/receipt-text";
import RotateCcw from "lucide-react-native/icons/rotate-ccw";
import X from "lucide-react-native/icons/x";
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
import { View } from "../../components/ui/Primitives";
import { Text } from "../../components/ui/Typography";
import { useAppearance, useTheme } from "../../components/ui/Appearance";
import { useToast } from "../../components/ui/Toast";
import { useAction } from "../../shared/useAction";
import { openFileUrl } from "../../../platform/files";
import { formatManilaDateTime } from "../../../core/web/app/shared/calendarDisplay";
import { formatPeso, gtCentavos } from "../../../core/web/app/shared/currency";
import {
  createAssignmentReceiptSignedUrl,
  decideAssignmentReceiptReview,
} from "../../../core/web/app/features/budget/services/workCashAssignmentService";
import type { PendingAssignmentReceiptReview } from "../../../core/web/app/features/budget/types";

const MAX_DECISION_REASON = 300;

function isImageReceipt(fileName?: string, mimeType?: string): boolean {
  if (mimeType && mimeType.toLowerCase().startsWith("image/")) return true;
  return /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(fileName || "");
}

/**
 * Native Accounting review card for pending subtask / work cash assignment
 * receipt packages (`get_pending_assignment_receipt_reviews` +
 * `decide_assignment_receipt_review`), enforcing independent SoD (`canDecide`).
 */
export function AssignmentReceiptReviewsCard({
  items,
  canSettle,
  onChanged,
}: {
  items: PendingAssignmentReceiptReview[];
  canSettle: boolean;
  onChanged: () => Promise<void>;
}) {
  const palette = useTheme();
  const { isDark } = useAppearance();
  const { toast } = useToast();
  const action = useAction();

  const [decisionTarget, setDecisionTarget] = useState<{
    item: PendingAssignmentReceiptReview;
    approve: boolean;
  } | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");

  if (items.length === 0) return null;

  const insetSurface = isDark
    ? withOpacity(palette.background, 0.72)
    : "#f7f9fd";

  const closeDecision = () => {
    if (action.busy) return;
    setDecisionTarget(null);
    setReason("");
    setReasonError("");
    action.clear();
  };

  const openReceiptFile = (
    item: PendingAssignmentReceiptReview,
    filePath: string,
  ) => {
    if (!filePath) return;
    void action.run(async () => {
      await openFileUrl(() =>
        createAssignmentReceiptSignedUrl(item.sourceKind, filePath),
      );
    });
  };

  const submitDecision = () => {
    if (!decisionTarget) return;
    const { item, approve } = decisionTarget;
    const trimmedReason = reason.trim();
    if (!approve && !trimmedReason) {
      setReasonError("Enter what needs to be corrected before sending back.");
      return;
    }
    setReasonError("");
    void action.run(async () => {
      const outcome = await decideAssignmentReceiptReview({
        assignmentId: item.assignmentId,
        taskId: item.taskId,
        subtaskId: item.subtaskId,
        approve,
        reason: approve ? undefined : trimmedReason,
      });
      await onChanged();
      const targetTitle = item.subtaskTitle || item.taskTitle;
      toast(
        approve
          ? outcome.autoCompleted
            ? `${targetTitle}: receipts approved and subtask auto-completed.`
            : `${targetTitle}: receipts approved by Accounting.`
          : `${targetTitle}: receipt corrections requested.`,
        "success",
      );
      setDecisionTarget(null);
      setReason("");
    });
  };

  const counterColor =
    reason.length >= MAX_DECISION_REASON
      ? palette.danger
      : reason.length >= Math.floor(MAX_DECISION_REASON * 0.85)
        ? palette.warning
        : palette.mutedLabel;

  return (
    <>
      <Card
        title="Subtask & work receipt reviews"
        icon={<ReceiptText size={16} color={palette.primary} />}
        badge={`${items.length} pending`}
      >
        <Notice tone="info">
          Verify attached receipts before clearing distributed cash assignments.
          Independent Accounting separation of duties applies.
        </Notice>

        {!!action.error && !decisionTarget && (
          <ErrorState context="action" error={action.error} />
        )}

        <View style={s.list}>
          {items.map((item) => {
            const targetTitle = item.subtaskTitle || item.taskTitle;
            const actionable = canSettle && item.canDecide;
            return (
              <View
                key={item.assignmentId}
                style={[
                  s.itemCard,
                  {
                    backgroundColor: insetSurface,
                    borderColor: palette.border,
                  },
                ]}
              >
                <View style={s.headerRow}>
                  <View
                    style={[
                      s.kindPill,
                      {
                        backgroundColor: palette.primarySoft,
                        borderColor: withOpacity(palette.primary, 0.25),
                      },
                    ]}
                  >
                    <Text style={[s.kindPillText, { color: palette.primary }]}>
                      {item.subtaskId ? "Subtask receipts" : "Work receipts"}
                    </Text>
                  </View>
                  <View
                    style={[
                      s.kindPill,
                      {
                        backgroundColor: item.workAccepted
                          ? palette.successSoft
                          : palette.warningSoft,
                        borderColor: withOpacity(
                          item.workAccepted ? palette.success : palette.warning,
                          0.28,
                        ),
                      },
                    ]}
                  >
                    <Text
                      style={[
                        s.kindPillText,
                        {
                          color: item.workAccepted
                            ? palette.success
                            : palette.warning,
                        },
                      ]}
                    >
                      {item.workAccepted
                        ? "Work accepted"
                        : "Awaiting work approval"}
                    </Text>
                  </View>
                </View>

                <Text
                  accessibilityRole="header"
                  style={[s.itemTitle, { color: palette.text }]}
                >
                  {targetTitle}
                </Text>
                {item.subtaskId ? (
                  <Text style={[s.itemSub, { color: palette.mutedLabel }]}>
                    in {item.taskTitle}
                  </Text>
                ) : null}

                <DetailGroup inset={false}>
                  <LabelValue
                    label="Submitted by"
                    value={item.submittedByName}
                  />
                  <LabelValue label="Cash source" value={item.sourceLabel} />
                  <LabelValue
                    label="Receipt total"
                    value={formatPeso(item.amount)}
                  />
                  {gtCentavos(item.returnedToPoolAmount, 0) && (
                    <LabelValue
                      label="Returned to pool"
                      value={formatPeso(item.returnedToPoolAmount)}
                      tone="success"
                    />
                  )}
                  {item.submittedAt && (
                    <LabelValue
                      label="Submitted (Asia/Manila)"
                      value={formatManilaDateTime(item.submittedAt)}
                    />
                  )}
                  {!!item.submissionNote && (
                    <LabelValue label="Note" value={item.submissionNote} />
                  )}
                </DetailGroup>

                {item.receipts.length > 0 && (
                  <View style={s.receiptList}>
                    {item.receipts.map((rcpt) => {
                      const img = isImageReceipt(rcpt.fileName, rcpt.mimeType);
                      const Icon = img ? ImageIcon : FileText;
                      return (
                        <Pressable
                          key={rcpt.id}
                          accessibilityRole="button"
                          accessibilityLabel={`Open assignment receipt ${rcpt.vendor || rcpt.fileName}`}
                          disabled={action.busy || !rcpt.filePath}
                          onPress={() => openReceiptFile(item, rcpt.filePath)}
                          style={({ pressed }) => [
                            s.receiptChip,
                            {
                              backgroundColor: pressed
                                ? palette.primarySoft
                                : palette.surface,
                              borderColor: palette.border,
                              opacity: action.busy ? 0.55 : 1,
                            },
                          ]}
                        >
                          <Icon size={14} color={palette.primary} />
                          <View style={s.receiptMeta}>
                            <Text
                              style={[s.receiptVendor, { color: palette.text }]}
                              numberOfLines={1}
                            >
                              {rcpt.vendor || "Receipt"} ·{" "}
                              {formatPeso(rcpt.amount)}
                            </Text>
                            <Text
                              style={[
                                s.receiptSub,
                                { color: palette.mutedLabel },
                              ]}
                              numberOfLines={1}
                            >
                              {rcpt.receiptNumber
                                ? `OR #${rcpt.receiptNumber} · `
                                : ""}
                              {rcpt.fileName}
                            </Text>
                          </View>
                          <ExternalLink size={13} color={palette.primary} />
                        </Pressable>
                      );
                    })}
                  </View>
                )}

                {actionable ? (
                  <View style={s.actions}>
                    <Button
                      icon={<Check size={15} color={palette.onPrimary} />}
                      disabled={action.busy}
                      onPress={() => {
                        action.clear();
                        setReason("");
                        setReasonError("");
                        setDecisionTarget({ item, approve: true });
                      }}
                    >
                      Approve receipts
                    </Button>
                    <Button
                      variant="outline"
                      icon={<RotateCcw size={15} color={palette.primary} />}
                      disabled={action.busy}
                      onPress={() => {
                        action.clear();
                        setReason("");
                        setReasonError("");
                        setDecisionTarget({ item, approve: false });
                      }}
                    >
                      Request corrections
                    </Button>
                  </View>
                ) : (
                  <Notice tone="neutral">
                    Independent Accounting Officer review is required to decide
                    this receipt package.
                  </Notice>
                )}
              </View>
            );
          })}
        </View>
      </Card>

      {decisionTarget && (
        <Sheet
          open
          title={
            decisionTarget.approve
              ? "Approve assignment receipts?"
              : "Request receipt corrections"
          }
          description={`${
            decisionTarget.item.subtaskTitle || decisionTarget.item.taskTitle
          } · ${decisionTarget.item.sourceLabel}`}
          busy={action.busy}
          onClose={closeDecision}
          footer={
            <View style={s.sheetActions}>
              <Button
                variant={decisionTarget.approve ? "primary" : "danger"}
                icon={
                  decisionTarget.approve ? (
                    <Check size={15} color={palette.onPrimary} />
                  ) : (
                    <RotateCcw size={15} color={palette.onPrimary} />
                  )
                }
                busy={action.busy}
                disabled={
                  action.busy || (!decisionTarget.approve && !reason.trim())
                }
                onPress={submitDecision}
              >
                {decisionTarget.approve
                  ? "Confirm approval"
                  : "Send corrections"}
              </Button>
              <Button
                variant="outline"
                icon={<X size={15} color={palette.primary} />}
                disabled={action.busy}
                onPress={closeDecision}
              >
                Cancel
              </Button>
            </View>
          }
        >
          {decisionTarget.approve ? (
            <Notice tone="info">
              Verify {formatPeso(decisionTarget.item.amount)} in receipts for{" "}
              {decisionTarget.item.subtaskTitle || decisionTarget.item.taskTitle}
              .
              {gtCentavos(decisionTarget.item.returnedToPoolAmount, 0)
                ? ` ${formatPeso(decisionTarget.item.returnedToPoolAmount)} unused cash was already returned to the pool.`
                : ""}{" "}
              Once both Task Lead work approval and Accounting receipt approval
              are complete, this subtask marks completed automatically.
            </Notice>
          ) : (
            <View style={s.fieldWrap}>
              <Field
                label="Correction reason"
                required
                multiline
                maxLength={MAX_DECISION_REASON}
                value={reason}
                onChangeText={(next) => {
                  setReason(next.slice(0, MAX_DECISION_REASON));
                  if (reasonError) setReasonError("");
                }}
                placeholder="Explain which receipt detail or file must be corrected"
                error={reasonError || undefined}
              />
              <Text style={[s.counter, { color: counterColor }]}>
                {reason.length} / {MAX_DECISION_REASON}
              </Text>
            </View>
          )}
          {!!action.error && <ErrorState context="action" error={action.error} />}
        </Sheet>
      )}
    </>
  );
}

const s = StyleSheet.create({
  list: {
    gap: 12,
  },
  itemCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  headerRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  kindPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  kindPillText: {
    fontSize: 11,
    fontWeight: "700",
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: "700",
  },
  itemSub: {
    fontSize: 12.5,
    marginTop: -6,
  },
  receiptList: {
    gap: 8,
  },
  receiptChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  receiptMeta: {
    flex: 1,
    gap: 2,
  },
  receiptVendor: {
    fontSize: 13,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  receiptSub: {
    fontSize: 11.5,
  },
  actions: {
    gap: 8,
    marginTop: 2,
  },
  sheetActions: {
    gap: 8,
  },
  fieldWrap: {
    gap: 4,
  },
  counter: {
    alignSelf: "flex-end",
    fontSize: 11.5,
    fontVariant: ["tabular-nums"],
  },
});
