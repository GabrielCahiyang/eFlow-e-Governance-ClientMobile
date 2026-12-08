import { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import Banknote from "lucide-react-native/icons/banknote";
import Check from "lucide-react-native/icons/check";
import Plus from "lucide-react-native/icons/plus";
import RotateCcw from "lucide-react-native/icons/rotate-ccw";
import ShieldCheck from "lucide-react-native/icons/shield-check";
import Upload from "lucide-react-native/icons/upload";
import X from "lucide-react-native/icons/x";
import {
  Button,
  Card,
  DateField,
  Field,
  Notice,
  Sheet,
  withOpacity,
} from "../../components/ui";
import { Text } from "../../components/ui/Typography";
import { useAppearance, useTheme } from "../../components/ui/Appearance";
import { formDraftKey, useRetainedDraft } from "../../shared/formDraftMemory";
import { PublicMessageError } from "../../shared/userMessages";
import { supabase } from "../../../platform/supabase";
import { chooseFiles } from "../../../platform/files";
import { getPhilippineCalendarDate } from "../../../core/web/app/shared/calendarDates";
import { formatManilaDate } from "../../../core/web/app/shared/calendarDisplay";
import {
  exceedsCentavos,
  formatPeso,
  gtCentavos,
  lteCentavos,
} from "../../../core/web/app/shared/currency";
import {
  OFFICE_PETTY_MAX_RECEIPTS,
  OFFICE_PETTY_OVERRIDE_MAX_LEN,
  computeReturnedAmount,
  getLiquidationDueStatus,
  validateOfficeReceiptsSubmission,
} from "../../../core/web/app/features/office-petty-cash/validation/officeCashValidation";
import type {
  OfficeCashCommand,
  OfficeCashRequest,
  OfficeReceipt,
  PettyAction,
} from "../../../core/web/app/features/office-petty-cash/types";

export const PETTY_CASH_ACTION_LABELS: Record<PettyAction, string> = {
  request: "Request petty cash",
  replenish: "Replenish fund",
  approve: "Approve request",
  reject: "Reject request",
  cancel: "Cancel request",
  release: "Record cash release",
  receipts: "Submit receipts",
  endorse: "Endorse receipts",
  return_receipts: "Return receipts",
  acknowledge_return: "Acknowledge cash received",
  approve_return: "Approve cash return",
  settle: "Settle petty cash",
};

type DraftReceipt = {
  vendor: string;
  number: string;
  date: string;
  amount: string;
  path: string;
  description?: string;
  overrideReason?: string;
  originLabel?: string;
  locked?: boolean;
  approvedByName?: string;
};

const RECEIPT_FORMATS = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
];

function parseMoney(raw: string): number {
  const cleaned = raw.replace(/,/g, "").trim();
  return /^\d+(?:\.\d{1,2})?$/.test(cleaned) ? Number(cleaned) : 0;
}

function initialDraftReceipts(
  request: OfficeCashRequest | undefined,
  returnOnly: boolean,
  canAttachReceipts: boolean,
): DraftReceipt[] {
  if (!request || returnOnly || !canAttachReceipts) return [];
  const approvedByPath = new Map(
    (request.assignmentReceipts ?? [])
      .filter(
        (item) =>
          item.locked === true || item.receiptReviewStatus === "approved",
      )
      .map((item) => [item.path, item]),
  );
  if (request.receipts?.length) {
    return request.receipts.map((item) => {
      const match = approvedByPath.get(item.path);
      return {
        vendor: item.vendor || "",
        number: item.number || "",
        date: item.date || getPhilippineCalendarDate(),
        amount:
          typeof item.amount === "number" && Number.isFinite(item.amount) && item.amount > 0
            ? String(item.amount)
            : "",
        path: item.path || "",
        description: item.description ?? "",
        overrideReason: item.overrideReason ?? "",
        originLabel: item.originLabel,
        locked: Boolean(item.locked || match),
        approvedByName:
          item.approvedByName || match?.accountingDecidedByName || undefined,
      };
    });
  }
  if (request.assignmentReceipts?.length) {
    return request.assignmentReceipts.map((item) => ({
      vendor: item.vendor || "",
      number: item.number || "",
      date: item.date || getPhilippineCalendarDate(),
      amount:
        typeof item.amount === "number" && Number.isFinite(item.amount) && item.amount > 0
          ? String(item.amount)
          : "",
      path: item.path || "",
      description: item.description ?? "",
      overrideReason: "",
      originLabel: item.subtaskTitle
        ? `${item.taskTitle} → ${item.subtaskTitle}${item.uploadedByName ? ` · ${item.uploadedByName}` : ""}`
        : `${item.taskTitle}${item.uploadedByName ? ` · ${item.uploadedByName}` : ""}`,
      locked: item.locked === true || item.receiptReviewStatus === "approved",
      approvedByName: item.accountingDecidedByName || undefined,
    }));
  }
  return [];
}

export function pettyCashActionIcon(kind: PettyAction, color: string) {
  switch (kind) {
    case "approve":
    case "settle":
      return <Check size={13} color={color} />;
    case "release":
    case "replenish":
      return <Banknote size={13} color={color} />;
    case "endorse":
      return <ShieldCheck size={13} color={color} />;
    case "receipts":
      return <Upload size={13} color={color} />;
    case "return_receipts":
      return <RotateCcw size={13} color={color} />;
    case "request":
      return <Plus size={13} color={color} />;
    default:
      return <X size={13} color={color} />;
  }
}

export interface OfficePettyCashSheetProps {
  office: string;
  actor: string;
  edit?: {
    kind: PettyAction;
    request?: OfficeCashRequest;
    returnOnly?: boolean;
  };
  pending?: OfficeCashCommand | null;
  ready: boolean;
  available: number;
  replenishable: number;
  ceiling: number;
  receiptLimit: number;
  allowReceiptOverride: boolean;
  liquidationDueDays: number;
  busy: boolean;
  actionError?: unknown;
  onRunAction: (
    task: () => Promise<void>,
    notice?: string,
  ) => Promise<boolean> | void;
  onExecute: (cmd: OfficeCashCommand, clearDraft: () => void) => Promise<void>;
  onClose: () => void;
}

export function OfficePettyCashSheet({
  office,
  actor,
  edit,
  pending,
  ready,
  available,
  replenishable,
  ceiling,
  receiptLimit,
  allowReceiptOverride,
  liquidationDueDays,
  busy,
  actionError,
  onRunAction,
  onExecute,
  onClose,
}: OfficePettyCashSheetProps) {
  const palette = useTheme();
  const { isDark } = useAppearance();
  const today = getPhilippineCalendarDate();
  const insetBg = isDark ? withOpacity(palette.background, 0.72) : "#f7f9fd";

  const activeKind: PettyAction = pending?.action ?? edit!.kind;
  const targetRequest = edit?.request;
  const hasAssignedAmountField = targetRequest?.assignedAmount !== undefined;
  const assignedAmount = Number(targetRequest?.assignedAmount ?? 0);
  const canAttachReceipts = hasAssignedAmountField
    ? gtCentavos(assignedAmount, 0)
    : true;
  const returnedAmount = targetRequest
    ? computeReturnedAmount(targetRequest)
    : 0;
  const spentAmount = Number(targetRequest?.spent ?? 0);
  const isHeadFallbackSettle =
    activeKind === "settle" &&
    Boolean(targetRequest?.headCanSettle) &&
    !targetRequest?.canSettle;
  const optionalSettleReference =
    activeKind === "settle" && gtCentavos(returnedAmount, 0);

  const [returnOnlyMode, setReturnOnlyMode] = useState(
    Boolean(
      activeKind === "receipts" && (edit?.returnOnly || !canAttachReceipts),
    ),
  );

  useEffect(() => {
    setReturnOnlyMode(
      Boolean(
        activeKind === "receipts" && (edit?.returnOnly || !canAttachReceipts),
      ),
    );
  }, [activeKind, edit?.returnOnly, targetRequest?.id, canAttachReceipts]);

  const draftScope =
    "office-petty:" +
    office +
    ":" +
    (edit
      ? edit.kind +
        ":" +
        (edit.request?.id ?? "office") +
        (edit.returnOnly ? ":return" : "")
      : "none");

  const [draft, updateDraft, clearDraft] = useRetainedDraft(
    formDraftKey(actor, draftScope),
    Boolean(edit) && !pending,
    () => ({
      amount: "",
      reference:
        edit?.kind === "receipts"
          ? edit.request?.liquidation_note || ""
          : edit?.kind === "settle" && gtCentavos(returnedAmount, 0)
            ? edit.request?.cash_return_receive_reference || ""
            : "",
      date: today,
      refundReceiptNumber:
        edit?.kind === "receipts"
          ? edit.request?.refund_receipt_number || ""
          : "",
      refundDate:
        edit?.kind === "receipts"
          ? edit.request?.refund_date || today
          : today,
      receipts:
        edit?.kind === "receipts"
          ? initialDraftReceipts(
              edit.request,
              Boolean(edit.returnOnly),
              canAttachReceipts,
            )
          : ([] as DraftReceipt[]),
    }),
  );

  const { amount, reference, date, refundReceiptNumber, refundDate, receipts } =
    draft;

  const updateReceipt = (index: number, patch: Partial<DraftReceipt>) =>
    updateDraft((old) => ({
      ...old,
      receipts: old.receipts.map((item, j) =>
        index === j ? { ...item, ...patch } : item,
      ),
    }));

  const parsedReceipts: OfficeReceipt[] = useMemo(
    () =>
      returnOnlyMode
        ? []
        : receipts.map((r) => ({
            vendor: r.vendor,
            number: r.number,
            date: r.date,
            amount: parseMoney(r.amount),
            path: r.path,
            description: r.description ?? "",
            overrideReason: r.overrideReason ?? "",
            originLabel: r.originLabel,
            locked: r.locked,
            approvedByName: r.approvedByName,
          })),
    [receipts, returnOnlyMode],
  );

  const receiptsValidation = useMemo(
    () =>
      activeKind === "receipts" && targetRequest
        ? validateOfficeReceiptsSubmission({
            releasedAmount: targetRequest.amount || 0,
            assignedAmount: hasAssignedAmountField ? assignedAmount : undefined,
            transactionDate: date,
            reference,
            receipts: parsedReceipts,
            refundReceiptNumber,
            refundDate,
            todayManila: today,
            ceiling,
            receiptLimit,
            allowReceiptOverride,
            liquidationDueDays,
          })
        : null,
    [
      activeKind,
      targetRequest,
      hasAssignedAmountField,
      assignedAmount,
      date,
      reference,
      parsedReceipts,
      refundReceiptNumber,
      refundDate,
      today,
      ceiling,
      receiptLimit,
      allowReceiptOverride,
      liquidationDueDays,
    ],
  );

  const dueStatus =
    activeKind === "receipts" && targetRequest?.liquidation_due_at
      ? getLiquidationDueStatus(targetRequest.liquidation_due_at, today)
      : null;

  const sheetTitle = pending
    ? PETTY_CASH_ACTION_LABELS[pending.action]
    : isHeadFallbackSettle
      ? gtCentavos(returnedAmount, 0)
        ? "Confirm cash return & settle (Head fallback)"
        : "Settle petty cash (Head fallback)"
      : activeKind === "settle" && gtCentavos(returnedAmount, 0)
        ? "Confirm cash return & settle"
        : activeKind === "receipts" &&
            returnOnlyMode &&
            parsedReceipts.length === 0
          ? "Return unused petty cash"
          : PETTY_CASH_ACTION_LABELS[activeKind];

  const submitLabel = pending
    ? "Resume cash action"
    : isHeadFallbackSettle
      ? "Confirm Head fallback settlement"
      : activeKind === "settle" && gtCentavos(returnedAmount, 0)
        ? "Confirm return & settle"
        : activeKind === "receipts" &&
            returnOnlyMode &&
            parsedReceipts.length === 0
          ? "Return unused cash"
          : PETTY_CASH_ACTION_LABELS[activeKind];

  const referenceLabel =
    activeKind === "request"
      ? "Purpose"
      : activeKind === "receipts"
        ? returnOnlyMode
          ? "Return reason / transaction reference"
          : "Liquidation note / transaction reference"
        : optionalSettleReference
          ? "Receiving OR # (optional)"
          : "Reason or transaction reference";

  const save = () => {
    void onRunAction(async () => {
      if (pending) {
        await onExecute(pending, clearDraft);
        return;
      }
      if (!edit || !ready) {
        throw new PublicMessageError(
          "Refresh to verify Office petty cash access.",
        );
      }
      const { kind, request } = edit;
      const trimmedRef = reference.trim();
      if (!date || date > today) {
        throw new PublicMessageError(
          "Enter a purpose or reference and a valid date.",
        );
      }
      if (!optionalSettleReference && !trimmedRef) {
        throw new PublicMessageError(
          "Enter a purpose or reference and a valid date.",
        );
      }

      const value = parseMoney(amount);
      if (kind === "request" || kind === "replenish") {
        const maximum = kind === "request" ? available : replenishable;
        if (
          !Number.isFinite(value) ||
          lteCentavos(value, 0) ||
          exceedsCentavos(value, maximum)
        ) {
          throw new PublicMessageError(
            "Enter an amount within the available office balance.",
          );
        }
      }

      if (kind === "receipts") {
        if (!receiptsValidation || !receiptsValidation.isValid) {
          throw new PublicMessageError(
            receiptsValidation?.blockingErrors[0] ||
              `Check the receipt details, attachments and the ${formatPeso(receiptLimit)} per-receipt limit.`,
          );
        }
        const sanitizedReceipts = parsedReceipts.map(
          ({
            originLabel: _originLabel,
            locked: _locked,
            approvedByName: _approvedByName,
            overrideReason,
            ...rest
          }) => {
            const trimmedOverride = overrideReason?.trim();
            const includeOverride =
              allowReceiptOverride &&
              exceedsCentavos(rest.amount, receiptLimit) &&
              Boolean(trimmedOverride);
            return includeOverride
              ? { ...rest, overrideReason: trimmedOverride }
              : rest;
          },
        );
        await onExecute(
          {
            key: crypto.randomUUID(),
            action: kind,
            data: {
              request: request?.id,
              amount: value,
              reference: trimmedRef,
              date,
              receipts: sanitizedReceipts,
              ...(receiptsValidation.requiresCashReturn
                ? {
                    refundReceiptNumber: refundReceiptNumber.trim(),
                    refundDate,
                  }
                : {}),
            },
          },
          clearDraft,
        );
        return;
      }

      if (kind === "settle") {
        const effectiveRef =
          trimmedRef ||
          (gtCentavos(returnedAmount, 0)
            ? request?.refund_receipt_number?.trim() ||
              `Accounting confirmed physical receipt of ${formatPeso(returnedAmount)} unused cash on ${formatManilaDate(date, date)}`
            : "");
        await onExecute(
          {
            key: crypto.randomUUID(),
            action: kind,
            data: {
              request: request?.id,
              amount: value,
              reference: effectiveRef || "Receipts verified and settled",
              ...(gtCentavos(returnedAmount, 0)
                ? { returnReference: effectiveRef }
                : {}),
              date,
              receipts: [],
            },
          },
          clearDraft,
        );
        return;
      }

      await onExecute(
        {
          key: crypto.randomUUID(),
          action: kind,
          data: {
            request: request?.id,
            amount: value,
            reference: trimmedRef,
            date,
            receipts: [],
          },
        },
        clearDraft,
      );
    }, "Office petty cash updated.");
  };

  const maximum = activeKind === "replenish" ? replenishable : available;

  return (
    <Sheet
      actionError={actionError}
      open
      title={sheetTitle}
      busy={busy}
      onClose={onClose}
      footer={
        <Button
          busy={busy}
          disabled={!pending && !ready}
          icon={pettyCashActionIcon(activeKind, palette.onPrimary)}
          onPress={save}
        >
          {submitLabel}
        </Button>
      }
    >
      {pending ? (
        <Notice tone="warning">
          We could not confirm your previous cash action. Tap &ldquo;Resume cash
          action&rdquo; to finish or verify the same attempt safely.
        </Notice>
      ) : (
        <>
          {!!targetRequest && (
            <Notice>
              {targetRequest.purpose} · {formatPeso(targetRequest.amount)}
            </Notice>
          )}

          {activeKind === "request" && (
            <Notice tone="neutral">
              {`Uses your office's ${formatPeso(ceiling)} revolving petty cash cap (${formatPeso(receiptLimit)}/receipt · ${liquidationDueDays}-day liquidation window). Separate from project budgets.`}
            </Notice>
          )}

          {activeKind === "replenish" && (
            <Notice tone="neutral">
              {`Replenish settled expenses up to your ${formatPeso(ceiling)} office petty cash cap. Available to replenish: ${formatPeso(replenishable)}.`}
            </Notice>
          )}

          {activeKind === "settle" && targetRequest && (
            <>
              {isHeadFallbackSettle && (
                <Notice tone="warning">
                  Audited Head fallback settlement: No eligible independent
                  Accounting Officer is available in this office. Your
                  settlement will be logged as a Head fallback action.
                </Notice>
              )}
              <View
                style={[
                  s.reconcileStrip,
                  { backgroundColor: insetBg, borderColor: palette.border },
                ]}
              >
                <View style={s.reconcileCol}>
                  <Text style={[s.reconcileK, { color: palette.mutedLabel }]}>
                    Released
                  </Text>
                  <Text style={[s.reconcileV, { color: palette.text }]}>
                    {formatPeso(targetRequest.amount)}
                  </Text>
                </View>
                <View style={s.reconcileCol}>
                  <Text style={[s.reconcileK, { color: palette.mutedLabel }]}>
                    Verified receipts
                  </Text>
                  <Text style={[s.reconcileV, { color: palette.text }]}>
                    {formatPeso(spentAmount)}
                  </Text>
                </View>
                <View style={s.reconcileCol}>
                  <Text style={[s.reconcileK, { color: palette.mutedLabel }]}>
                    Cash returned
                  </Text>
                  <Text
                    style={[
                      s.reconcileV,
                      {
                        color: gtCentavos(returnedAmount, 0)
                          ? palette.primary
                          : palette.text,
                      },
                    ]}
                  >
                    {formatPeso(returnedAmount)}
                  </Text>
                </View>
              </View>
              {gtCentavos(returnedAmount, 0) && (
                <Notice tone="info">
                  {targetRequest.refund_receipt_number
                    ? `Requester refund OR: ${targetRequest.refund_receipt_number}. `
                    : ""}
                  {`Confirming below records physical receipt of ${formatPeso(returnedAmount)} unused cash and settles this advance in one step. Receiving OR # below is optional.`}
                </Notice>
              )}
            </>
          )}

          {(activeKind === "request" || activeKind === "replenish") && (
            <Field
              label={`Amount (up to ${formatPeso(maximum)})`}
              required
              value={amount}
              onChangeText={(next) => updateDraft({ amount: next })}
              keyboardType="decimal-pad"
            />
          )}

          {activeKind === "receipts" && targetRequest && receiptsValidation && (
            <>
              <Notice tone={dueStatus?.isOverdue ? "danger" : "info"}>
                {dueStatus
                  ? `Liquidation window: ${dueStatus.label}.`
                  : `Liquidation window: Due within ${liquidationDueDays} ${liquidationDueDays === 1 ? "day" : "days"} of cash release.`}
              </Notice>

              <View
                style={[
                  s.reconcileStrip,
                  { backgroundColor: insetBg, borderColor: palette.border },
                ]}
              >
                <View style={s.reconcileCol}>
                  <Text style={[s.reconcileK, { color: palette.mutedLabel }]}>
                    Released
                  </Text>
                  <Text style={[s.reconcileV, { color: palette.text }]}>
                    {formatPeso(receiptsValidation.releasedAmount)}
                  </Text>
                </View>
                <View style={s.reconcileCol}>
                  <Text style={[s.reconcileK, { color: palette.mutedLabel }]}>
                    Receipts
                  </Text>
                  <Text
                    style={[
                      s.reconcileV,
                      {
                        color: receiptsValidation.exceedsReleased
                          ? palette.danger
                          : palette.text,
                      },
                    ]}
                  >
                    {formatPeso(receiptsValidation.receiptTotal)}
                  </Text>
                </View>
                <View style={s.reconcileCol}>
                  <Text style={[s.reconcileK, { color: palette.mutedLabel }]}>
                    To return
                  </Text>
                  <Text
                    style={[
                      s.reconcileV,
                      {
                        color: receiptsValidation.requiresCashReturn
                          ? palette.primary
                          : palette.text,
                      },
                    ]}
                  >
                    {formatPeso(receiptsValidation.unusedCash)}
                  </Text>
                </View>
              </View>

              {returnOnlyMode ? (
                <View style={s.returnOnlyBox}>
                  <Notice tone="info">
                    {canAttachReceipts
                      ? `Returning the full ${formatPeso(receiptsValidation.releasedAmount)} unspent petty cash with no expenses claimed.`
                      : `This office petty cash was not assigned to any task or subtask — return the full ${formatPeso(receiptsValidation.releasedAmount)} unused advance to Accounting.`}
                  </Notice>
                  {canAttachReceipts && !busy && (
                    <Button
                      compact
                      variant="ghost"
                      onPress={() => setReturnOnlyMode(false)}
                    >
                      Have receipts to attach instead?
                    </Button>
                  )}
                </View>
              ) : (
                <>
                  <Notice tone="neutral">
                    {allowReceiptOverride
                      ? `Single-receipt limit is ${formatPeso(receiptLimit)} (receipts above this require a written override reason).`
                      : `Each receipt must be at most ${formatPeso(receiptLimit)} (Office Budget single-receipt limit).`}
                    {hasAssignedAmountField &&
                    gtCentavos(assignedAmount, 0) &&
                    assignedAmount < receiptsValidation.releasedAmount
                      ? ` Up to ${formatPeso(assignedAmount)} was assigned to work; return the unassigned balance as unused cash.`
                      : ""}
                  </Notice>

                  {receipts.map((r, i) => {
                    const itemErr = receiptsValidation.receipts[i];
                    const rowLocked = busy || r.locked === true;
                    const parsedAmt = parseMoney(r.amount);
                    const overLimit =
                      parsedAmt > 0 && exceedsCentavos(parsedAmt, receiptLimit);
                    const showOverride = overLimit && allowReceiptOverride;
                    return (
                      <Card
                        key={i}
                        title={`Receipt ${i + 1}${r.originLabel ? ` · ${r.originLabel}` : ""}`}
                        badge={
                          r.locked
                            ? `Locked${r.approvedByName ? ` · ${r.approvedByName}` : ""}`
                            : undefined
                        }
                      >
                        {!!itemErr?.duplicate && (
                          <Notice tone="danger">{itemErr.duplicate}</Notice>
                        )}
                        <Field
                          label="Vendor"
                          required
                          editable={!rowLocked}
                          value={r.vendor}
                          onChangeText={(v) => updateReceipt(i, { vendor: v })}
                        />
                        <Field
                          label="Receipt number"
                          required
                          editable={!rowLocked}
                          value={r.number}
                          onChangeText={(v) => updateReceipt(i, { number: v })}
                        />
                        <DateField
                          label="Receipt date"
                          required
                          disabled={rowLocked}
                          value={r.date}
                          max={getPhilippineCalendarDate()}
                          onChange={(v) => {
                            if (!rowLocked) updateReceipt(i, { date: v });
                          }}
                        />
                        <Field
                          label="Actual cost"
                          required
                          editable={!rowLocked}
                          value={r.amount}
                          error={
                            overLimit && !allowReceiptOverride
                              ? itemErr?.amount || undefined
                              : undefined
                          }
                          onChangeText={(v) => updateReceipt(i, { amount: v })}
                          keyboardType="decimal-pad"
                        />
                        {showOverride && (
                          <Field
                            label="Override reason (10–300 chars)"
                            required
                            multiline
                            maxLength={OFFICE_PETTY_OVERRIDE_MAX_LEN}
                            showCount
                            editable={!rowLocked}
                            value={r.overrideReason || ""}
                            placeholder={`Explain why this receipt exceeds ${formatPeso(receiptLimit)}`}
                            onChangeText={(v) =>
                              updateReceipt(i, { overrideReason: v })
                            }
                          />
                        )}
                        {!r.locked && (
                          <>
                            <Button
                              variant="outline"
                              busy={busy}
                              icon={<Upload size={15} color={palette.primary} />}
                              onPress={() =>
                                void onRunAction(async () => {
                                  const [file] = await chooseFiles(RECEIPT_FORMATS);
                                  if (!file) return;
                                  const bytes = await file.arrayBuffer();
                                  if (
                                    !RECEIPT_FORMATS.includes(file.type) ||
                                    bytes.byteLength > 10 * 1024 * 1024
                                  ) {
                                    throw new PublicMessageError(
                                      "Choose a PDF, JPG, PNG or WebP up to 10 MB.",
                                    );
                                  }
                                  const path =
                                    targetRequest.id + "/" + crypto.randomUUID();
                                  const { error } = await supabase.storage
                                    .from("office-petty-receipts")
                                    .upload(path, bytes, {
                                      contentType: file.type,
                                      upsert: false,
                                    });
                                  if (error) throw error;
                                  updateReceipt(i, { path });
                                })
                              }
                            >
                              {r.path ? "Replace receipt" : "Attach receipt"}
                            </Button>
                            <Button
                              variant="ghost"
                              disabled={busy}
                              icon={<X size={15} color={palette.primary} />}
                              onPress={() =>
                                updateDraft((old) => ({
                                  ...old,
                                  receipts: old.receipts.filter(
                                    (_, j) => i !== j,
                                  ),
                                }))
                              }
                            >
                              Remove receipt
                            </Button>
                          </>
                        )}
                      </Card>
                    );
                  })}

                  {receipts.length < OFFICE_PETTY_MAX_RECEIPTS && (
                    <Button
                      variant="outline"
                      disabled={busy}
                      icon={<Plus size={15} color={palette.primary} />}
                      onPress={() =>
                        updateDraft((old) => ({
                          ...old,
                          receipts: [
                            ...old.receipts,
                            {
                              vendor: "",
                              number: "",
                              date,
                              amount: "",
                              path: "",
                            },
                          ],
                        }))
                      }
                    >
                      Add receipt
                    </Button>
                  )}
                </>
              )}

              {receiptsValidation.requiresCashReturn && (
                <Card title="Unused cash return">
                  <Field
                    label="Refund receipt / OR # (optional)"
                    value={refundReceiptNumber}
                    onChangeText={(next) =>
                      updateDraft({ refundReceiptNumber: next })
                    }
                  />
                  <DateField
                    label="Cash return date"
                    required
                    value={refundDate}
                    max={getPhilippineCalendarDate()}
                    onChange={(next) => updateDraft({ refundDate: next })}
                  />
                </Card>
              )}
            </>
          )}

          <Field
            label={referenceLabel}
            required={!optionalSettleReference}
            value={reference}
            onChangeText={(next) => updateDraft({ reference: next })}
            multiline
          />

          <DateField
            label="Transaction date"
            required
            value={date}
            max={getPhilippineCalendarDate()}
            onChange={(next) => updateDraft({ date: next })}
          />
        </>
      )}
    </Sheet>
  );
}

const s = StyleSheet.create({
  reconcileStrip: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  reconcileCol: {
    flex: 1,
    minWidth: 92,
    gap: 2,
  },
  reconcileK: {
    fontSize: 11,
    fontWeight: "600",
  },
  reconcileV: {
    fontSize: 14,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  returnOnlyBox: {
    gap: 6,
  },
});
