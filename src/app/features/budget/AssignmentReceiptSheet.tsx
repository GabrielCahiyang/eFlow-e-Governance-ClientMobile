import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Switch } from "react-native";
import Check from "lucide-react-native/icons/check";
import FileText from "lucide-react-native/icons/file-text";
import Upload from "lucide-react-native/icons/upload";
import X from "lucide-react-native/icons/x";
import {
  Button,
  Choice,
  DateField,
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
import { useAction } from "../../shared/useAction";
import {
  asServiceFile,
  chooseFiles,
  type PickedFile,
} from "../../../platform/files";
import {
  getPhilippineCalendarDate,
  historicalDateError,
} from "../../../core/web/app/shared/calendarDates";
import {
  formatPeso,
  fromCentavos,
  toCentavos,
} from "../../../core/web/app/shared/currency";
import {
  DEFAULT_PER_RECEIPT_LIMIT,
  getCurrentFiscalYear,
} from "../../../core/web/app/features/budget/constants";
import { fetchBudgetSections } from "../../../core/web/app/features/budget/services/budgetSectionService";
import { loadOfficeCash } from "../../../core/web/app/features/office-petty-cash/services/officeCash";
import {
  recordAssignmentReceipt,
  submitSubtaskCashClearance,
} from "../../../core/web/app/features/budget/services/workCashAssignmentService";
import type {
  ReceiptItem,
  WorkCashAssignment,
} from "../../../core/web/app/features/budget/types";

const ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
];
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_VENDOR_LEN = 120;
const MAX_RECEIPT_NUM_LEN = 60;
const MAX_DESC_LEN = 300;
const OVERRIDE_MIN_LEN = 10;
const OVERRIDE_MAX_LEN = 300;

export interface AssignmentReceiptSheetProps {
  actor: string;
  orgId: string;
  assignment: WorkCashAssignment;
  workTitle: string;
  perReceiptLimit?: number;
  allowReceiptLimitOverride?: boolean;
  onSaved: () => Promise<void>;
  onClose: () => void;
}

/**
 * Native bottom sheet for logging an expense receipt directly against a
 * distributed work cash assignment (`record_assignment_receipt`) and optionally
 * submitting clearance to Accounting (`submit_subtask_cash_clearance`).
 */
export function AssignmentReceiptSheet({
  actor,
  orgId,
  assignment,
  workTitle,
  perReceiptLimit,
  allowReceiptLimitOverride,
  onSaved,
  onClose,
}: AssignmentReceiptSheetProps) {
  const palette = useTheme();
  const { isDark } = useAppearance();
  const { toast } = useToast();
  const assertAccess = useAccountActionAccess();
  const action = useAction();

  const isOfficeCash = assignment.sourceKind === "office_petty_cash";
  const policyOrgId = assignment.sourceOrgId || orgId;
  const hasExplicitLimit =
    typeof perReceiptLimit === "number" &&
    Number.isFinite(perReceiptLimit) &&
    perReceiptLimit > 0;
  const hasExplicitOverride = allowReceiptLimitOverride !== undefined;

  const [loadedPolicy, setLoadedPolicy] = useState<{
    perReceiptLimit?: number;
    allowReceiptLimitOverride?: boolean;
  } | null>(null);

  useEffect(() => {
    if ((hasExplicitLimit && hasExplicitOverride) || !policyOrgId) return;
    let active = true;
    const loadPolicy = async () => {
      try {
        if (isOfficeCash) {
          const snap = await loadOfficeCash(policyOrgId).catch(() => null);
          if (active && snap) {
            setLoadedPolicy({
              perReceiptLimit: snap.receiptLimit,
              allowReceiptLimitOverride: snap.allowReceiptOverride,
            });
            return;
          }
        }
        const sections = await fetchBudgetSections(
          policyOrgId,
          getCurrentFiscalYear(),
        ).catch(() => null);
        if (
          active &&
          sections &&
          (sections.perReceiptLimit !== undefined ||
            sections.allowReceiptLimitOverride !== undefined)
        ) {
          setLoadedPolicy({
            perReceiptLimit: sections.perReceiptLimit,
            allowReceiptLimitOverride: sections.allowReceiptLimitOverride,
          });
          return;
        }
        if (!isOfficeCash) {
          const snap = await loadOfficeCash(policyOrgId).catch(() => null);
          if (active && snap) {
            setLoadedPolicy({
              perReceiptLimit: snap.receiptLimit,
              allowReceiptLimitOverride: snap.allowReceiptOverride,
            });
          }
        }
      } catch {
        // Keep safe defaults when policy lookup is unavailable.
      }
    };
    void loadPolicy();
    return () => {
      active = false;
    };
  }, [hasExplicitLimit, hasExplicitOverride, isOfficeCash, policyOrgId]);

  const effectivePerReceiptLimit = hasExplicitLimit
    ? perReceiptLimit!
    : loadedPolicy?.perReceiptLimit !== undefined &&
        Number.isFinite(loadedPolicy.perReceiptLimit) &&
        loadedPolicy.perReceiptLimit > 0
      ? loadedPolicy.perReceiptLimit
      : DEFAULT_PER_RECEIPT_LIMIT;

  const effectiveAllowOverride = hasExplicitOverride
    ? Boolean(allowReceiptLimitOverride)
    : Boolean(loadedPolicy?.allowReceiptLimitOverride ?? false);

  const [vendor, setVendor] = useState("");
  const [receiptNumber, setReceiptNumber] = useState("");
  const [receiptDate, setReceiptDate] = useState(() =>
    getPhilippineCalendarDate(),
  );
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [allocationLineId, setAllocationLineId] = useState(
    assignment.fundingLines[0]?.allocationLineId || "",
  );
  const [pickedFile, setPickedFile] = useState<PickedFile | undefined>();
  const [fileError, setFileError] = useState("");
  const [submittedOnce, setSubmittedOnce] = useState(false);

  const canSubmitDirectly = Boolean(
    assignment.subtaskId || assignment.sourceKind === "office_petty_cash",
  );
  const [submitNow, setSubmitNow] = useState(canSubmitDirectly);

  const [receiptRecorded, setReceiptRecorded] = useState(false);
  const recordedReceiptIdRef = useRef<string | null>(null);

  const hasFundingLines = !isOfficeCash && assignment.fundingLines.length > 0;
  const trimmedAmount = amount.trim();
  const validAmountFormat = /^\d+(?:\.\d{1,2})?$/.test(trimmedAmount);
  const enteredNum = validAmountFormat ? Number(trimmedAmount) : 0;
  const enteredCents = enteredNum > 0 ? toCentavos(enteredNum) : 0;
  const limitCents = toCentavos(effectivePerReceiptLimit);
  const unspentCents = toCentavos(assignment.unspentAmount);

  const exceedsLimit =
    effectivePerReceiptLimit > 0 && enteredCents > limitCents;
  const showOverrideField = exceedsLimit && effectiveAllowOverride;

  const overrideError = useMemo(() => {
    if (!showOverrideField) return "";
    const trimmed = overrideReason.trim();
    if (!trimmed) {
      return `Enter an override reason explaining why this receipt exceeds ${formatPeso(effectivePerReceiptLimit)}.`;
    }
    if (trimmed.length < OVERRIDE_MIN_LEN) {
      return `Override reason must be at least ${OVERRIDE_MIN_LEN} characters.`;
    }
    if (trimmed.length > OVERRIDE_MAX_LEN) {
      return `Override reason must be ${OVERRIDE_MAX_LEN} characters or less.`;
    }
    return "";
  }, [showOverrideField, overrideReason, effectivePerReceiptLimit]);

  const validationError = useMemo(() => {
    if (!vendor.trim()) return "Enter the vendor or payee name.";
    if (isOfficeCash && !receiptNumber.trim()) {
      return "Enter the OR / receipt number for office petty cash.";
    }
    const dateErr = historicalDateError(receiptDate, "Receipt date");
    if (dateErr) return dateErr;
    if (!trimmedAmount || !validAmountFormat) {
      return "Enter a valid receipt amount up to two decimal places.";
    }
    if (!Number.isFinite(enteredNum) || enteredCents <= 0) {
      return "Enter a receipt amount greater than ₱0.00.";
    }
    if (exceedsLimit && !effectiveAllowOverride) {
      return `Receipt exceeds the ${formatPeso(effectivePerReceiptLimit)} single-receipt limit set in Office Budget.`;
    }
    if (enteredCents > unspentCents) {
      return `Receipt exceeds the ${formatPeso(assignment.unspentAmount)} remaining on this assignment.`;
    }
    if (overrideError) return overrideError;
    if (!description.trim()) return "Describe what was purchased.";
    if (hasFundingLines && !allocationLineId) {
      return "Choose the approved funding account for this expense.";
    }
    if (!pickedFile) return "Attach a receipt photo (JPG, PNG, WebP) or PDF.";
    if (
      pickedFile.size > MAX_FILE_BYTES ||
      !ALLOWED_MIME_TYPES.includes(pickedFile.type)
    ) {
      return "Attach a JPG, PNG, WebP, or PDF receipt up to 10 MB.";
    }
    return "";
  }, [
    vendor,
    isOfficeCash,
    receiptNumber,
    receiptDate,
    trimmedAmount,
    validAmountFormat,
    enteredNum,
    enteredCents,
    exceedsLimit,
    effectiveAllowOverride,
    effectivePerReceiptLimit,
    unspentCents,
    assignment.unspentAmount,
    overrideError,
    description,
    hasFundingLines,
    allocationLineId,
    pickedFile,
  ]);

  const handlePickFile = async () => {
    if (action.busy || receiptRecorded) return;
    setFileError("");
    try {
      const files = await chooseFiles(ALLOWED_MIME_TYPES, false);
      const next = files[0];
      if (!next) return;
      if (
        next.size > MAX_FILE_BYTES ||
        !ALLOWED_MIME_TYPES.includes(next.type)
      ) {
        setFileError("Attach a JPG, PNG, WebP, or PDF receipt up to 10 MB.");
        return;
      }
      setPickedFile(next);
    } catch {
      setFileError("Could not read the selected file. Try choosing it again.");
    }
  };

  const handleSubmit = () => {
    setSubmittedOnce(true);
    if (!recordedReceiptIdRef.current && validationError) return;

    const numericAmount = fromCentavos(enteredCents);
    const trimmedDesc = description.trim();
    const trimmedOverride = overrideReason.trim();
    const finalDescription =
      showOverrideField && trimmedOverride
        ? (() => {
            const suffix = ` [Override: ${trimmedOverride}]`;
            if (suffix.length >= MAX_DESC_LEN) {
              return suffix.trim().slice(0, MAX_DESC_LEN);
            }
            return `${trimmedDesc
              .slice(0, Math.max(0, MAX_DESC_LEN - suffix.length))
              .trimEnd()}${suffix}`;
          })()
        : trimmedDesc;

    const items: ReceiptItem[] | undefined =
      hasFundingLines && allocationLineId
        ? [
            {
              id: crypto.randomUUID(),
              allocationLineId,
              quantity: 1,
              unit: "lot",
              particular: trimmedDesc,
              purpose: `${workTitle} — ${finalDescription}`.slice(0, 200),
              amount: numericAmount,
            },
          ]
        : undefined;

    const shouldSubmitToAccounting = canSubmitDirectly && submitNow;

    void action.run(async () => {
      assertAccess(actor);
      if (!recordedReceiptIdRef.current) {
        const serviceFile = await asServiceFile(pickedFile!);
        const receiptId = await recordAssignmentReceipt({
          assignment,
          actor,
          vendor: vendor.trim(),
          receiptNumber: receiptNumber.trim() || undefined,
          receiptDate,
          description: finalDescription,
          amount: numericAmount,
          items,
          file: serviceFile,
        });
        recordedReceiptIdRef.current = receiptId || "recorded";
        setReceiptRecorded(true);
      }
      if (shouldSubmitToAccounting) {
        await submitSubtaskCashClearance({
          taskId: assignment.taskId,
          subtaskId: assignment.subtaskId ?? null,
          note: finalDescription,
        });
      }
      await onSaved();
      toast(
        shouldSubmitToAccounting
          ? "Receipt logged and submitted to Accounting."
          : "Receipt saved to assignment.",
        "success",
      );
      onClose();
    });
  };

  const close = () => {
    if (action.busy) return;
    action.clear();
    onClose();
  };

  const fieldsLocked = action.busy || receiptRecorded;
  const leftoverCents = Math.max(0, unspentCents - enteredCents);
  const insetSurface = isDark
    ? withOpacity(palette.background, 0.72)
    : "#f7f9fd";
  const dateErr = historicalDateError(receiptDate, "Receipt date");

  return (
    <Sheet
      open
      title="Log assignment receipt"
      description={`${workTitle} · ${assignment.sourceLabel}`}
      busy={action.busy}
      onClose={close}
      footer={
        <View style={s.footerActions}>
          <Button
            icon={<Check size={15} color={palette.onPrimary} />}
            busy={action.busy}
            disabled={
              action.busy || (!receiptRecorded && Boolean(validationError))
            }
            onPress={handleSubmit}
          >
            {receiptRecorded && canSubmitDirectly && submitNow
              ? "Retry submit to Accounting"
              : canSubmitDirectly && submitNow
                ? "Save & submit to Accounting"
                : "Save receipt"}
          </Button>
          <Button
            variant="outline"
            icon={<X size={15} color={palette.primary} />}
            disabled={action.busy}
            onPress={close}
          >
            Cancel
          </Button>
        </View>
      }
    >
      <DetailGroup>
        <LabelValue
          label="Remaining assignment balance"
          value={formatPeso(assignment.unspentAmount)}
          tone="success"
        />
        <LabelValue
          label="Single-receipt limit"
          value={`${formatPeso(effectivePerReceiptLimit)}${
            effectiveAllowOverride ? " · override w/ reason" : " · strict"
          }`}
        />
        {enteredCents > 0 && (
          <LabelValue
            label="Balance after this receipt"
            value={formatPeso(fromCentavos(leftoverCents))}
          />
        )}
      </DetailGroup>

      <Field
        label="Vendor or payee"
        required
        editable={!fieldsLocked}
        maxLength={MAX_VENDOR_LEN}
        value={vendor}
        onChangeText={(next) => setVendor(next.slice(0, MAX_VENDOR_LEN))}
        placeholder="e.g. National Book Store"
      />

      <Field
        label={isOfficeCash ? "OR / receipt number" : "OR / receipt number (optional)"}
        required={isOfficeCash}
        editable={!fieldsLocked}
        maxLength={MAX_RECEIPT_NUM_LEN}
        value={receiptNumber}
        onChangeText={(next) =>
          setReceiptNumber(next.slice(0, MAX_RECEIPT_NUM_LEN))
        }
        placeholder="e.g. OR-2026-00412"
      />

      <DateField
        label="Receipt date"
        required
        disabled={fieldsLocked}
        value={receiptDate}
        max={getPhilippineCalendarDate()}
        error={dateErr || undefined}
        onChange={setReceiptDate}
      />

      <MoneyField
        label="Amount (PHP)"
        required
        disabled={fieldsLocked}
        value={amount}
        max={assignment.unspentAmount}
        ceilingLabel={`Max remaining: ${formatPeso(assignment.unspentAmount)}`}
        onChangeText={(next) => setAmount(next)}
        placeholder={`Up to ${formatPeso(assignment.unspentAmount)}`}
        error={
          exceedsLimit && !effectiveAllowOverride
            ? `Exceeds the ${formatPeso(effectivePerReceiptLimit)} Office Budget single-receipt limit.`
            : enteredCents > unspentCents
              ? `Exceeds the ${formatPeso(assignment.unspentAmount)} remaining on this assignment.`
              : undefined
        }
      />

      {showOverrideField && (
        <Field
          label="Limit override reason"
          required
          multiline
          editable={!fieldsLocked}
          maxLength={OVERRIDE_MAX_LEN}
          showCount
          value={overrideReason}
          onChangeText={(next) =>
            setOverrideReason(next.slice(0, OVERRIDE_MAX_LEN))
          }
          placeholder="Explain why this purchase exceeds the single-receipt limit"
          error={
            submittedOnce || overrideReason.length > 0
              ? overrideError || undefined
              : undefined
          }
        />
      )}

      {hasFundingLines && (
        <Choice
          label="Approved funding account"
          required
          disabled={fieldsLocked}
          searchable={assignment.fundingLines.length > 5}
          value={allocationLineId}
          options={assignment.fundingLines.map((line) => ({
            value: line.allocationLineId,
            label: line.sourceName || "Approved source",
            description: formatPeso(line.amount),
          }))}
          onChange={setAllocationLineId}
        />
      )}

      <Field
        label="Purchase description"
        required
        multiline
        editable={!fieldsLocked}
        maxLength={MAX_DESC_LEN}
        showCount
        value={description}
        onChangeText={(next) => setDescription(next.slice(0, MAX_DESC_LEN))}
        placeholder="What was purchased for this work?"
      />

      <View style={s.fileSection}>
        <Text style={[s.fileLabel, { color: palette.text }]}>
          Receipt evidence (JPG, PNG, WebP, or PDF) *
        </Text>
        {pickedFile ? (
          <View
            style={[
              s.pickedFileRow,
              { backgroundColor: insetSurface, borderColor: palette.border },
            ]}
          >
            <FileText size={16} color={palette.primary} />
            <View style={s.pickedMeta}>
              <Text
                style={[s.pickedName, { color: palette.text }]}
                numberOfLines={1}
              >
                {pickedFile.name}
              </Text>
              <Text style={[s.pickedSub, { color: palette.mutedLabel }]}>
                {Math.max(1, Math.round(pickedFile.size / 1024))} KB
              </Text>
            </View>
            {!fieldsLocked && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Remove selected receipt file"
                onPress={() => setPickedFile(undefined)}
                style={s.clearFileBtn}
              >
                <X size={15} color={palette.mutedLabel} />
              </Pressable>
            )}
          </View>
        ) : null}
        <Button
          variant="outline"
          icon={<Upload size={15} color={palette.primary} />}
          disabled={fieldsLocked}
          onPress={() => void handlePickFile()}
        >
          {pickedFile ? "Replace receipt file" : "Attach receipt file"}
        </Button>
        {!!fileError && <Notice tone="danger">{fileError}</Notice>}
      </View>

      {canSubmitDirectly && (
        <View
          style={[
            s.toggleBox,
            { backgroundColor: insetSurface, borderColor: palette.border },
          ]}
        >
          <View style={s.toggleCopy}>
            <Text style={[s.toggleTitle, { color: palette.text }]}>
              Submit directly to Accounting now
            </Text>
            <Text style={[s.toggleSub, { color: palette.mutedLabel }]}>
              {leftoverCents > 0
                ? `Sends logged receipts for review and returns ${formatPeso(fromCentavos(leftoverCents))} unused cash to the pool.`
                : "Sends logged receipts to Accounting for independent review."}
            </Text>
          </View>
          <Switch
            accessibilityLabel="Submit directly to Accounting now"
            value={submitNow}
            disabled={action.busy}
            onValueChange={setSubmitNow}
            trackColor={{ false: palette.border, true: palette.primary }}
          />
        </View>
      )}

      {submittedOnce && !receiptRecorded && !!validationError && (
        <Notice tone="warning">{validationError}</Notice>
      )}
      {!!action.error && <ErrorState context="action" error={action.error} />}
    </Sheet>
  );
}

const s = StyleSheet.create({
  footerActions: {
    gap: 8,
  },
  fileSection: {
    gap: 8,
  },
  fileLabel: {
    fontSize: 13.5,
    fontWeight: "600",
  },
  pickedFileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  pickedMeta: {
    flex: 1,
    gap: 2,
  },
  pickedName: {
    fontSize: 13,
    fontWeight: "600",
  },
  pickedSub: {
    fontSize: 11.5,
  },
  clearFileBtn: {
    padding: 4,
  },
  toggleBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  toggleCopy: {
    flex: 1,
    gap: 2,
  },
  toggleTitle: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  toggleSub: {
    fontSize: 12,
    lineHeight: 16,
  },
});
