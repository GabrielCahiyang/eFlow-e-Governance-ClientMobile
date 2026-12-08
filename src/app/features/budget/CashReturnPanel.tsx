import { useTheme } from "../../components/ui/Appearance";
import {
  Button,
  Card,
  ErrorState,
  Field,
  LabelValue,
  Loading,
  Notice,
  peso,
} from "../../components/ui";
import { Text } from "../../components/ui/Typography";
import { useFacts } from "../../shared/useFacts";
import { useAuth } from "../authentication";
import { useAction } from "../../shared/useAction";
import { useToast } from "../../components/ui/Toast";
import { formDraftKey, useRetainedDraft } from "../../shared/formDraftMemory";
import { saveSharedWork } from "../../shared/sharedWorkRequest";
import { draftStore } from "../../../platform/draftStore";
import { nativeWindow } from "../../../platform/webRuntime";
import { PublicMessageError } from "../../shared/userMessages";
import { confirmAction } from "../../shared/confirm";
import { toCentavos } from "../../../core/web/app/shared/currency";
import { useCashRequestUpdates } from "./useCashRequestUpdates";
import {
  fetchCashReturnClearance,
  verifySavedReturn,
  type CashReturnClearance,
} from "./workFinancialClearance";

const MAX_RETURN_REFERENCE = 2000;

export function CashReturnPanel({
  liquidationId,
  rootId,
  version,
  amount,
  readOnly,
  onSaved,
}: {
  liquidationId: string;
  rootId: string;
  version: number;
  amount: number;
  readOnly?: boolean;
  onSaved: () => Promise<void>;
}) {
  const { profile } = useAuth();
  const palette = useTheme();
  const actor = profile?.id;
  const action = useAction();
  const { toast } = useToast();
  const scope = `cash-return:${liquidationId}:${version}`;
  const facts = useFacts(
    `cash-return:${actor}:${liquidationId}:${version}`,
    () => fetchCashReturnClearance(liquidationId),
    !!actor && amount > 0,
  );
  const recovery = useFacts(
    `cash-return-recovery:${actor}:${scope}`,
    async () =>
      verifySavedReturn(
        await draftStore.get(actor!, scope),
        liquidationId,
        version,
        amount,
      ),
    !!actor && amount > 0,
  );
  useCashRequestUpdates(rootId, !!actor && amount > 0, facts.refresh);
  const [draft, updateDraft, clearDraft] = useRetainedDraft(
    formDraftKey(actor, scope),
    true,
    () => ({ reference: "" }),
  );
  if (!(amount > 0)) return null;
  const current = facts.loading || facts.error ? undefined : facts.data;
  const returnVerified = Boolean(current?.received || current?.approved);
  const permitted =
    !!current &&
    current.packageVersion === version &&
    toCentavos(current.amount) === toCentavos(amount);
  const referenceLen = draft.reference.length;
  const referenceRatio = referenceLen / MAX_RETURN_REFERENCE;
  const counterColor =
    referenceRatio >= 1
      ? palette.danger
      : referenceRatio >= 0.85
        ? palette.warning
        : palette.mutedLabel;

  const send = (kind: "acknowledge" | "approve") =>
    void action
      .run(async () => {
        if (!actor) throw new PublicMessageError("Sign in again.");
        const pending = recovery.data;
        const fresh = await fetchCashReturnClearance(liquidationId);
        if (
          !pending &&
          (fresh.packageVersion !== version ||
            toCentavos(fresh.amount) !== toCentavos(amount) ||
            !(kind === "acknowledge" ? fresh.canAcknowledge : fresh.canApprove))
        )
          throw new PublicMessageError(
            "The return or your authority changed. Refresh the receipt package.",
          );
        if (!pending && !draft.reference.trim())
          throw new PublicMessageError(
            "Enter the official receiving OR # or receipt reference.",
          );
        if (
          !pending &&
          !(await confirmAction(
            "Acknowledge cash received?",
            `Confirm you physically received ${peso(amount)}.`,
            "Acknowledge receipt",
          ))
        )
          return;
        const key = pending?.id ?? crypto.randomUUID();
        const expected = pending?.args.p_action ?? kind;
        await saveSharedWork<CashReturnClearance>(
          actor,
          scope,
          "record_cash_return",
          pending ?? {
            id: key,
            args: {
              p_liquidation: liquidationId,
              p_version: version,
              p_action: kind,
              p_amount: amount,
              p_reference: draft.reference.trim(),
              p_key: key,
            },
          },
          (value): value is CashReturnClearance =>
            !!value &&
            typeof value === "object" &&
            "liquidationId" in value &&
            value.liquidationId === liquidationId &&
            "packageVersion" in value &&
            value.packageVersion === version &&
            (expected === "acknowledge"
              ? "received" in value && value.received === true
              : ("approved" in value && value.approved === true) ||
                ("received" in value && value.received === true)),
          !!pending,
        );
        clearDraft();
        toast(
          expected === "acknowledge"
            ? "Cash return verified by Accounting."
            : "Cash return verified.",
          "success",
        );
        nativeWindow.dispatchEvent({ type: "eflow:finance-updated" });
        nativeWindow.dispatchEvent({ type: "eflow:expenses-updated" });
        await Promise.all([facts.refresh(), recovery.refresh(), onSaved()]);
      })
      .then((success) => {
        if (!success) void recovery.refresh();
      });

  return (
    <Card title="Unused cash return">
      {!!action.error && <ErrorState context="action" error={action.error} />}
      <LabelValue label="Amount to return" value={peso(amount)} />
      {facts.loading && !facts.data ? (
        <Loading label="Checking cash return" layout="verification" />
      ) : facts.error ? (
        <ErrorState error={facts.error} retry={() => void facts.refresh()} />
      ) : (
        <Notice tone={returnVerified ? "success" : "info"}>
          {returnVerified
            ? `Returned cash (${peso(amount)}) verified by Accounting.`
            : `Accounting verifies physical receipt of the ${peso(amount)} unused cash return and records the receiving OR # during settlement.`}
        </Notice>
      )}
      {!!current?.reference && (
        <LabelValue label="Receiving reference" value={current.reference} />
      )}
      {!!recovery.error && (
        <ErrorState
          error={recovery.error}
          retry={() => void recovery.refresh()}
        />
      )}
      {!readOnly &&
        permitted &&
        current.canAcknowledge &&
        !returnVerified &&
        !recovery.data &&
        !recovery.loading &&
        !recovery.error && (
          <>
            <Field
              label="Receiving reference"
              required
              placeholder="Enter the official receiving OR # or receipt reference"
              value={draft.reference}
              onChangeText={(reference) => updateDraft({ reference })}
              maxLength={MAX_RETURN_REFERENCE}
              editable={!action.busy}
              multiline
            />
            <Text
              style={{
                fontSize: 11.5,
                textAlign: "right",
                color: counterColor,
                fontVariant: ["tabular-nums"],
              }}
            >
              {referenceLen.toLocaleString()} /{" "}
              {MAX_RETURN_REFERENCE.toLocaleString()}
            </Text>
            <Button
              busy={action.busy}
              disabled={!draft.reference.trim()}
              onPress={() => send("acknowledge")}
            >
              Acknowledge cash received
            </Button>
          </>
        )}
      {!readOnly && !!recovery.data && (
        <Button
          busy={action.busy}
          disabled={
            facts.loading ||
            !!facts.error ||
            recovery.loading ||
            !!recovery.error
          }
          onPress={() =>
            send(
              recovery.data?.args.p_action === "approve"
                ? "approve"
                : "acknowledge",
            )
          }
        >
          Check saved return action
        </Button>
      )}
    </Card>
  );
}
