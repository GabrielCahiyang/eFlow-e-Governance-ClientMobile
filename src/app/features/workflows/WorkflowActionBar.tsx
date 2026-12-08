import { useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import Check from "lucide-react-native/icons/check";
import RotateCcw from "lucide-react-native/icons/rotate-ccw";
import Send from "lucide-react-native/icons/send";
import X from "lucide-react-native/icons/x";
import { Button, Field, Notice, space } from "../../components/ui";
import { useTheme } from "../../components/ui/Appearance";
import { useToast } from "../../components/ui/Toast";
import { confirmAction } from "../../shared/confirm";
import { useAction } from "../../shared/useAction";
import { userErrorMessage } from "../../shared/userMessages";
import { INPUT_LIMITS } from "../../../core/web/app/shared/inputLimits";
import {
  advanceWorkflowToken,
  resubmitWorkflowInstance,
} from "../../../core/web/app/features/workflows/services/workflowService";
import { broadcastWorkflowDomainRefresh } from "./useWorkflowStates";

export interface WorkflowActionBarProps {
  tokenId?: string | null;
  instanceId: string;
  mode: "decide" | "resubmit";
  canReturn?: boolean;
  canReject?: boolean;
  requireRemarksOnReturn?: boolean;
  isRequester?: boolean;
  isAdmin?: boolean;
  readOnly?: boolean;
  /** Confirm irreversible stage decisions via native dialog (defaults to true). */
  confirmDecisions?: boolean;
  onCompleted?: () => Promise<void> | void;
}

/**
 * Graph-driven native runtime approval bar.
 * Works automatically for built-in and admin-created custom roles while enforcing
 * separation of duties (requester & Admin never see approval controls).
 */
export function WorkflowActionBar({
  tokenId,
  instanceId,
  mode,
  canReturn = true,
  canReject = false,
  requireRemarksOnReturn = true,
  isRequester = false,
  isAdmin = false,
  readOnly = false,
  confirmDecisions = true,
  onCompleted,
}: WorkflowActionBarProps) {
  const palette = useTheme();
  const { toast } = useToast();
  const action = useAction();
  const { fontScale, width } = useWindowDimensions();
  const stackButtons = fontScale > 1.35 || width < 360;

  const [remarks, setRemarks] = useState("");
  const [remarksError, setRemarksError] = useState<string | undefined>();
  const [pendingKind, setPendingKind] = useState<
    "approve" | "return" | "reject" | "resubmit" | null
  >(null);

  if (isAdmin) return null;
  if (mode === "decide" && (!tokenId || isRequester)) return null;
  if (mode === "resubmit" && !isRequester) return null;

  const handleDecision = async (decision: "approve" | "return" | "reject") => {
    if (!tokenId || action.busy || readOnly) return;
    const trimmed = remarks.trim();
    const needsRemarks =
      decision === "reject" ||
      (decision === "return" && requireRemarksOnReturn !== false);

    if (needsRemarks && !trimmed) {
      setRemarksError("Add a short note before sending back or rejecting.");
      return;
    }

    if (confirmDecisions) {
      const title =
        decision === "approve"
          ? "Approve this stage?"
          : decision === "return"
            ? "Send back for changes?"
            : "Reject this request?";
      const message =
        decision === "approve"
          ? "Your approval will be recorded and routed to the next stage or final completion."
          : trimmed || "This item will be sent back for revisions.";
      const buttonLabel =
        decision === "approve"
          ? "Approve"
          : decision === "return"
            ? "Send back"
            : "Reject";
      const accepted = await confirmAction(
        title,
        message,
        buttonLabel,
        decision === "reject",
      );
      if (!accepted) return;
    }

    setRemarksError(undefined);
    setPendingKind(decision);
    try {
      let rpcError: unknown;
      const ok = await action.run(async () => {
        try {
          const result = await advanceWorkflowToken(tokenId, decision, trimmed);
          setRemarks("");
          broadcastWorkflowDomainRefresh();
          toast(
            decision === "approve"
              ? result.status === "completed"
                ? "Approved and completed."
                : "Stage approved — forwarded to next approver."
              : decision === "return"
                ? "Sent back for changes."
                : "Request rejected.",
            "success",
          );
          await onCompleted?.();
        } catch (err) {
          rpcError = err;
          throw err;
        }
      });
      if (!ok && rpcError) {
        toast(userErrorMessage(rpcError, "action"), "error");
      }
    } finally {
      setPendingKind(null);
    }
  };

  const handleResubmit = async () => {
    if (action.busy || readOnly) return;
    setRemarksError(undefined);
    setPendingKind("resubmit");
    try {
      let rpcError: unknown;
      const ok = await action.run(async () => {
        try {
          await resubmitWorkflowInstance(instanceId, remarks.trim());
          setRemarks("");
          broadcastWorkflowDomainRefresh();
          toast("Request resubmitted.", "success");
          await onCompleted?.();
        } catch (err) {
          rpcError = err;
          throw err;
        }
      });
      if (!ok && rpcError) {
        toast(userErrorMessage(rpcError, "action"), "error");
      }
    } finally {
      setPendingKind(null);
    }
  };

  const busy = action.busy || Boolean(pendingKind);

  return (
    <View style={s.container}>
      <Field
        label={mode === "resubmit" ? "Resubmission note" : "Review note"}
        value={remarks}
        maxLength={INPUT_LIMITS.REASON}
        showCount
        multiline
        editable={!busy && !readOnly}
        error={remarksError}
        placeholder={
          mode === "resubmit"
            ? "Optional note on what you updated…"
            : "Optional note (required when sending back or rejecting)…"
        }
        onChangeText={(next) => {
          setRemarks(next);
          if (remarksError) setRemarksError(undefined);
        }}
      />

      {Boolean(action.error) && (
        <Notice tone="danger">
          {userErrorMessage(action.error, "action")}
        </Notice>
      )}

      <View style={[s.actions, stackButtons && s.actionsStacked]}>
        {mode === "decide" ? (
          <>
            <Button
              busy={pendingKind === "approve"}
              disabled={busy || readOnly}
              icon={<Check size={15} color={palette.onPrimary} />}
              style={!stackButtons && s.flexButton}
              onPress={() => void handleDecision("approve")}
            >
              Approve
            </Button>

            {canReturn && (
              <Button
                variant="outline"
                busy={pendingKind === "return"}
                disabled={busy || readOnly}
                icon={<RotateCcw size={15} color={palette.primary} />}
                style={!stackButtons && s.flexButton}
                onPress={() => void handleDecision("return")}
              >
                Send back
              </Button>
            )}

            {canReject && (
              <Button
                variant="danger"
                busy={pendingKind === "reject"}
                disabled={busy || readOnly}
                icon={<X size={15} color={palette.onDanger} />}
                style={!stackButtons && s.flexButton}
                onPress={() => void handleDecision("reject")}
              >
                Reject
              </Button>
            )}
          </>
        ) : (
          <Button
            busy={pendingKind === "resubmit"}
            disabled={busy || readOnly}
            icon={<Send size={15} color={palette.onPrimary} />}
            onPress={() => void handleResubmit()}
          >
            Resubmit request
          </Button>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  container: { gap: space.sm },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space.sm,
  },
  actionsStacked: {
    flexDirection: "column",
  },
  flexButton: {
    flexGrow: 1,
    flexBasis: 120,
  },
});
