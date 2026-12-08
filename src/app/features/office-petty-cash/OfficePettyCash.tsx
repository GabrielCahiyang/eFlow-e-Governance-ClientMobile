import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Banknote from "lucide-react-native/icons/banknote";
import CircleAlert from "lucide-react-native/icons/circle-alert";
import Clock3 from "lucide-react-native/icons/clock-3";
import Coins from "lucide-react-native/icons/coins";
import FileText from "lucide-react-native/icons/file-text";
import GitBranch from "lucide-react-native/icons/git-branch";
import Plus from "lucide-react-native/icons/plus";
import ReceiptIcon from "lucide-react-native/icons/receipt";
import RotateCcw from "lucide-react-native/icons/rotate-ccw";
import Users from "lucide-react-native/icons/users";
import Wallet from "lucide-react-native/icons/wallet";
import {
  Button,
  Card,
  Empty,
  ErrorState,
  Loading,
  Notice,
  Row,
  Status,
  peso,
  withOpacity,
} from "../../components/ui";
import { Text } from "../../components/ui/Typography";
import { useAppearance, useTheme } from "../../components/ui/Appearance";
import { useAuth } from "../authentication";
import { useFacts } from "../../shared/useFacts";
import { useToast } from "../../components/ui/Toast";
import { useAction } from "../../shared/useAction";
import { createLiveRefreshController } from "../../shared/liveUpdates";
import {
  PublicMessageError,
  isDeterministicRejection,
} from "../../shared/userMessages";
import { useAccountActionAccess } from "../../shared/AccountActionAccess";
import { supabase } from "../../../platform/supabase";
import { openFileUrl } from "../../../platform/files";
import { draftStore } from "../../../platform/draftStore";
import { nativeWindow } from "../../../platform/webRuntime";
import { isAppointedOfficeHead } from "../../../core/web/app/shared/officeAuthority";
import { isAdminRole } from "../../../core/web/app/shared/roles";
import {
  formatManilaDate,
  formatManilaDateTime,
} from "../../../core/web/app/shared/calendarDisplay";
import {
  formatPeso,
  gtCentavos,
  toCentavos,
  fromCentavos,
} from "../../../core/web/app/shared/currency";
import {
  OFFICE_PETTY_CASH_CEILING,
  OFFICE_PETTY_LIQUIDATION_DUE_DAYS,
  OFFICE_PETTY_RECEIPT_LIMIT,
  computeReturnedAmount,
  getLiquidationDueStatus,
} from "../../../core/web/app/features/office-petty-cash/validation/officeCashValidation";
import type {
  OfficeCashCommand,
  OfficeCashRequest,
  OfficeCashSnapshot,
  PettyAction,
} from "../../../core/web/app/features/office-petty-cash/types";
import {
  WORKFLOWS_CHANGED_EVENT,
  advanceWorkflowToken,
} from "../../../core/web/app/features/workflows/services/workflowService";
import { getWorkflowEntityCapabilities } from "../../../core/web/app/features/workflows/types";
import {
  ApprovalJourneyStrip,
  ApprovalStageBadgeButton,
  WorkflowActionBar,
  broadcastWorkflowDomainRefresh,
  useWorkflowStates,
} from "../workflows";
import {
  OfficePettyCashSheet,
  PETTY_CASH_ACTION_LABELS,
  pettyCashActionIcon,
} from "./OfficePettyCashSheet";

type ActionSpec = {
  kind: PettyAction;
  label: string;
  accessibilityLabel: string;
  primary?: boolean;
  returnOnly?: boolean;
};

function formatPettyCashSuccessToast(cmd: OfficeCashCommand): string {
  if (
    cmd.action === "receipts" &&
    Array.isArray(cmd.data.receipts) &&
    cmd.data.receipts.length === 0
  ) {
    return "Unused cash return submitted — Accounting notified.";
  }
  if (cmd.action === "settle" && cmd.data.returnReference) {
    return "Cash return confirmed & settled.";
  }
  const map: Record<PettyAction, string> = {
    request: "Petty cash request submitted.",
    replenish: "Petty cash fund replenished.",
    approve: "Petty cash request approved.",
    reject: "Petty cash request rejected.",
    cancel: "Petty cash request cancelled.",
    release: "Petty cash release recorded.",
    receipts: "Receipts submitted.",
    endorse: "Receipts endorsed.",
    return_receipts: "Receipts returned.",
    acknowledge_return: "Cash return acknowledged.",
    approve_return: "Cash return approved.",
    settle: "Petty cash settled.",
  };
  return map[cmd.action];
}

export function OfficePettyCash({
  office,
  requestId,
}: {
  office: string;
  requestId?: string;
}) {
  const { profile, organization, can } = useAuth();
  const palette = useTheme();
  const { isDark } = useAppearance();
  const [filter, setFilter] = useState<"all" | "action" | "mine">("all");
  const assertAccess = useAccountActionAccess();
  const actor = profile?.id || "";
  const isAdmin = isAdminRole(profile?.role);
  const ownOffice = profile?.org_id === office;
  const hasPerm = useCallback(
    (permission: string) =>
      !isAdmin && typeof can === "function" && can(permission),
    [can, isAdmin],
  );
  const head =
    !isAdmin &&
    ownOffice &&
    isAppointedOfficeHead(profile, organization ? [organization] : []);
  const accounting =
    !isAdmin &&
    ownOffice &&
    profile?.is_active !== false &&
    (profile?.role === "accounting_staff" ||
      (Boolean(profile?.custom_role_key?.trim()) &&
        (hasPerm("navigation.accounting_releases") ||
          hasPerm("accounting.release_cash") ||
          hasPerm("accounting.settle_liquidation"))));

  const scope = "office-petty-cash:" + office;
  const facts = useFacts(
    scope + ":" + actor,
    async () => {
      const { data, error } = await supabase.rpc("office_petty_cash_snapshot", {
        p_office: office,
      });
      if (error) throw error;
      return data as OfficeCashSnapshot;
    },
    !!office && !!actor,
  );
  const recovery = useFacts(
    scope + ":recovery:" + actor,
    () => draftStore.get<OfficeCashCommand>(actor, scope),
    !!office && !!actor,
  );

  const data = facts.error ? undefined : facts.data;
  const ready =
    !!data && !facts.loading && !recovery.loading && !recovery.error;
  const pending = recovery.data;

  const trackableIds = useMemo(
    () =>
      (data?.requests ?? [])
        .filter((item) => item.status === "pending" || item.status === "approved")
        .map((item) => item.id),
    [data?.requests],
  );
  const workflowStates = useWorkflowStates(
    "office_petty_cash",
    trackableIds,
    Boolean(data && trackableIds.length > 0),
  );
  const wfCaps = getWorkflowEntityCapabilities("office_petty_cash");

  const refreshAll = useCallback(async () => {
    await Promise.all([facts.refresh(), workflowStates.refresh()]);
  }, [facts.refresh, workflowStates.refresh]);

  useEffect(() => {
    if (!office || !actor) return;
    const live = createLiveRefreshController({
      onRefresh: () => void refreshAll(),
    });
    const schedule = live.schedule;
    nativeWindow.addEventListener("eflow:office-petty", schedule);
    nativeWindow.addEventListener(WORKFLOWS_CHANGED_EVENT, schedule);
    return () => {
      live.dispose();
      nativeWindow.removeEventListener("eflow:office-petty", schedule);
      nativeWindow.removeEventListener(WORKFLOWS_CHANGED_EVENT, schedule);
    };
  }, [office, actor, refreshAll]);

  const { toast } = useToast();
  const action = useAction();

  const viewReceipt = (path: string) =>
    void action.run(async () => {
      const opened = await openFileUrl(async () => {
        const { data: signed, error } = await supabase.storage
          .from("office-petty-receipts")
          .createSignedUrl(path, 60);
        if (error) throw error;
        if (!signed?.signedUrl)
          throw new PublicMessageError("This receipt is unavailable.");
        return signed.signedUrl;
      });
      if (!opened) {
        throw new PublicMessageError(
          "Allow pop-ups for eFlow in your browser, then tap the receipt again.",
        );
      }
    });

  const [edit, setEdit] = useState<{
    kind: PettyAction;
    request?: OfficeCashRequest;
    returnOnly?: boolean;
  }>();

  const start = (
    kind: PettyAction,
    request?: OfficeCashRequest,
    options?: { returnOnly?: boolean },
  ) => {
    action.clear();
    setEdit({ kind, request, returnOnly: options?.returnOnly });
  };

  const ceiling =
    data?.ceiling !== undefined &&
    Number.isFinite(data.ceiling) &&
    data.ceiling > 0
      ? data.ceiling
      : OFFICE_PETTY_CASH_CEILING;
  const receiptLimit =
    data?.receiptLimit !== undefined &&
    Number.isFinite(data.receiptLimit) &&
    data.receiptLimit > 0
      ? data.receiptLimit
      : OFFICE_PETTY_RECEIPT_LIMIT;
  const allowReceiptOverride = Boolean(data?.allowReceiptOverride);
  const liquidationDueDays =
    data?.liquidationDueDays !== undefined &&
    Number.isFinite(data.liquidationDueDays) &&
    data.liquidationDueDays > 0
      ? Math.round(data.liquidationDueDays)
      : OFFICE_PETTY_LIQUIDATION_DUE_DAYS;

  const canReplenish =
    !isAdmin &&
    ownOffice &&
    (data?.canReplenish ?? (hasPerm("accounting.release_cash") || accounting));

  const canReleaseRequest = (r: OfficeCashRequest) =>
    !isAdmin &&
    r.status === "approved" &&
    (r.canRelease ??
      data?.canReleaseAny ??
      (hasPerm("accounting.release_cash") || accounting));

  const canEndorseReceipts = (r: OfficeCashRequest) =>
    !isAdmin &&
    actor !== r.requester &&
    r.status === "receipt_review" &&
    (head || hasPerm("navigation.department_budgets"));

  const canStandardSettle = (r: OfficeCashRequest) =>
    !isAdmin &&
    actor !== r.requester &&
    r.status === "receipt_approved" &&
    (r.canSettle === true ||
      (r.canSettle === undefined &&
        (hasPerm("accounting.settle_liquidation") || accounting)));

  const canHeadFallbackSettle = (r: OfficeCashRequest) =>
    !isAdmin &&
    actor !== r.requester &&
    r.status === "receipt_approved" &&
    r.headCanSettle === true;

  const getWorkflowMeta = (r: OfficeCashRequest) => {
    const wf = workflowStates.states[r.id] ?? null;
    const hasActiveWorkflow = Boolean(
      r.status === "pending" && wf && wf.instanceStatus === "in_progress",
    );
    const canActOnWorkflow = Boolean(
      hasActiveWorkflow &&
        !isAdmin &&
        actor !== r.requester &&
        wf?.canAct &&
        wf?.tokenId,
    );
    const canApproveViaLegacyOrSnapshot =
      !hasActiveWorkflow &&
      !workflowStates.loading &&
      !isAdmin &&
      actor !== r.requester &&
      r.status === "pending" &&
      (r.canApproveWorkflow ?? head);
    return {
      wf,
      hasActiveWorkflow,
      canActOnWorkflow,
      canApproveViaLegacyOrSnapshot,
    };
  };

  async function execute(cmd: OfficeCashCommand, clearDraft: () => void) {
    assertAccess(actor);
    const targetRequest =
      edit?.request ||
      data?.requests.find((item) => item.id === cmd.data.request);
    const useWorkflowToken =
      (cmd.action === "approve" || cmd.action === "reject") &&
      Boolean(targetRequest?.workflowTokenId);

    if (useWorkflowToken && targetRequest?.workflowTokenId) {
      const remarks = String(cmd.data.reference || "").trim();
      await advanceWorkflowToken(
        targetRequest.workflowTokenId,
        cmd.action === "approve" ? "approve" : "reject",
        remarks,
      );
      clearDraft();
      await draftStore.remove(actor, scope);
      toast(
        formatPettyCashSuccessToast(cmd),
        cmd.action === "reject" ? "warning" : "success",
      );
      setEdit(undefined);
      broadcastWorkflowDomainRefresh();
      nativeWindow.dispatchEvent({ type: "eflow:office-petty" });
      await recovery.refresh();
      await refreshAll();
      return;
    }

    await draftStore.set(actor, scope, cmd);
    assertAccess(actor);
    const { error } = await supabase.rpc("office_petty_cash_command", {
      p_office: office,
      p_key: cmd.key,
      p_action: cmd.action,
      p_data: cmd.data,
    });
    if (error) {
      if (
        !pending &&
        (isDeterministicRejection(error) ||
          (/^[0-9A-Z]{5}$/.test(error.code || "") &&
            !error.code.startsWith("08") &&
            error.code !== "57014"))
      ) {
        await draftStore.remove(actor, scope);
      }
      await recovery.refresh();
      throw Object.assign(new Error(error.message), { code: error.code });
    }
    clearDraft();
    await draftStore.remove(actor, scope);
    toast(
      formatPettyCashSuccessToast(cmd),
      ["reject", "return_receipts"].includes(cmd.action)
        ? "warning"
        : "success",
    );
    setEdit(undefined);
    broadcastWorkflowDomainRefresh();
    nativeWindow.dispatchEvent({ type: "eflow:office-petty" });
    await recovery.refresh();
    await refreshAll();
  }

  const needsActorAction = (r: OfficeCashRequest) => {
    const { canActOnWorkflow, canApproveViaLegacyOrSnapshot } =
      getWorkflowMeta(r);
    return (
      canActOnWorkflow ||
      canApproveViaLegacyOrSnapshot ||
      canReleaseRequest(r) ||
      canEndorseReceipts(r) ||
      canStandardSettle(r) ||
      canHeadFallbackSettle(r) ||
      (actor === r.requester && r.status === "released")
    );
  };

  const scopedRequests = (data?.requests ?? []).filter(
    (r) => !requestId || r.id === requestId,
  );
  const actionNeededCount = scopedRequests.filter(needsActorAction).length;
  const mineCount = scopedRequests.filter((r) => r.requester === actor).length;
  const visibleRequests = requestId
    ? scopedRequests
    : scopedRequests.filter((r) =>
        filter === "action"
          ? needsActorAction(r)
          : filter === "mine"
            ? r.requester === actor
            : true,
      );

  const rowActionSpecs = (r: OfficeCashRequest): ActionSpec[] => {
    if (pending || !ready) return [];
    const list: ActionSpec[] = [];
    const { hasActiveWorkflow, canApproveViaLegacyOrSnapshot } =
      getWorkflowMeta(r);
    const returned = computeReturnedAmount(r);
    const hasAssignedAmountField = r.assignedAmount !== undefined;
    const assignedAmount = Number(r.assignedAmount ?? 0);
    const hasAssignedWork = hasAssignedAmountField
      ? gtCentavos(assignedAmount, 0)
      : true;

    if (actor === r.requester && ["pending", "approved"].includes(r.status)) {
      list.push({
        kind: "cancel",
        label: "Cancel request",
        accessibilityLabel: `${PETTY_CASH_ACTION_LABELS.cancel} for ${r.purpose}`,
      });
    }
    if (!hasActiveWorkflow && canApproveViaLegacyOrSnapshot) {
      list.push(
        {
          kind: "approve",
          label: "Approve",
          accessibilityLabel: `${PETTY_CASH_ACTION_LABELS.approve} for ${r.purpose}`,
          primary: true,
        },
        {
          kind: "reject",
          label: "Reject",
          accessibilityLabel: `${PETTY_CASH_ACTION_LABELS.reject} for ${r.purpose}`,
        },
      );
    }
    if (canReleaseRequest(r)) {
      list.push({
        kind: "release",
        label: "Record release",
        accessibilityLabel: `${PETTY_CASH_ACTION_LABELS.release} for ${r.purpose}`,
        primary: true,
      });
    }
    if (actor === r.requester && r.status === "released") {
      if (hasAssignedWork) {
        list.push({
          kind: "receipts",
          label: "Submit receipts",
          accessibilityLabel: `${PETTY_CASH_ACTION_LABELS.receipts} for ${r.purpose}`,
        });
        if (r.receipts.length === 0 && !(r.assignmentReceipts?.length)) {
          list.push({
            kind: "receipts",
            label: "Return unused cash",
            accessibilityLabel: `Return unused cash for ${r.purpose}`,
            returnOnly: true,
          });
        }
      } else {
        list.push({
          kind: "receipts",
          label: "Return unused cash",
          accessibilityLabel: `Return unused cash for ${r.purpose}`,
          primary: true,
          returnOnly: true,
        });
      }
    }
    if (canEndorseReceipts(r)) {
      list.push(
        {
          kind: "endorse",
          label: "Endorse",
          accessibilityLabel: `${PETTY_CASH_ACTION_LABELS.endorse} for ${r.purpose}`,
          primary: true,
        },
        {
          kind: "return_receipts",
          label: "Return",
          accessibilityLabel: `${PETTY_CASH_ACTION_LABELS.return_receipts} for ${r.purpose}`,
        },
      );
    }
    if (canStandardSettle(r)) {
      list.push({
        kind: "settle",
        label: gtCentavos(returned, 0) ? "Confirm return & settle" : "Settle",
        accessibilityLabel: `${PETTY_CASH_ACTION_LABELS.settle} for ${r.purpose}`,
        primary: true,
      });
    } else if (canHeadFallbackSettle(r)) {
      list.push({
        kind: "settle",
        label: gtCentavos(returned, 0)
          ? "Confirm return & settle (Head fallback)"
          : "Settle (Head fallback)",
        accessibilityLabel: `Settle petty cash (Head fallback) for ${r.purpose}`,
        primary: true,
      });
    }
    return list;
  };

  return (
    <View style={s.root}>
      {facts.loading && !data && (
        <Loading label="Loading Office petty cash" layout="summary" />
      )}
      {!!facts.error && (
        <ErrorState error={facts.error} retry={() => void facts.refresh()} />
      )}
      {!!recovery.error && (
        <ErrorState
          error={recovery.error}
          retry={() => void recovery.refresh()}
        />
      )}
      {!!action.notice && <Notice tone="neutral">{action.notice}</Notice>}
      {!!data && (
        <>
          <LinearGradient
            colors={[palette.heroStart, palette.heroEnd]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[
              s.heroCard,
              {
                borderColor: isDark
                  ? withOpacity(palette.primary, 0.28)
                  : "rgba(148, 186, 255, 0.24)",
              },
            ]}
          >
            <View>
              <Text style={s.heroEyebrow}>Office revolving fund</Text>
              <Text style={s.heroSub}>
                {`${formatPeso(ceiling)} cap · ${formatPeso(receiptLimit)}/receipt${allowReceiptOverride ? " (override allowed)" : ""} · ${liquidationDueDays}-day window · Separate from project budgets`}
              </Text>
            </View>
            <View style={s.heroPods}>
              <View style={s.heroPod}>
                <View style={s.heroPodBadge}>
                  <Coins size={16} color="#ffffff" />
                </View>
                <View style={s.podCopy}>
                  <Text style={s.podLabel}>Available</Text>
                  <Text style={s.podValue}>{peso(data.available)}</Text>
                </View>
              </View>
              <View style={s.heroPod}>
                <View style={s.heroPodBadge}>
                  <Wallet size={16} color="#ffffff" />
                </View>
                <View style={s.podCopy}>
                  <Text style={s.podLabel}>Reserved</Text>
                  <Text style={s.podValue}>{peso(data.reserved)}</Text>
                </View>
              </View>
            </View>
            <View style={s.heroPills}>
              <View
                style={[
                  s.heroMicroPill,
                  data.outstanding > 0 && s.heroMicroPillWarn,
                ]}
              >
                <Text style={s.heroMicroText}>
                  Outstanding {peso(data.outstanding)}
                </Text>
              </View>
              {canReplenish && (
                <View style={s.heroMicroPill}>
                  <Text style={s.heroMicroText}>
                    Can replenish {peso(data.replenishable)}
                  </Text>
                </View>
              )}
            </View>
          </LinearGradient>

          {!requestId && !pending && ready && ownOffice && !isAdmin && (
            <View style={s.topActions}>
              <Button
                style={s.topActionBtn}
                icon={<Plus size={15} color={palette.onPrimary} />}
                onPress={() => start("request")}
              >
                Request cash
              </Button>
              {canReplenish && data.replenishable > 0 && (
                <Button
                  variant="outline"
                  style={s.topActionBtn}
                  icon={<Banknote size={15} color={palette.primary} />}
                  onPress={() => start("replenish")}
                >
                  Replenish
                </Button>
              )}
            </View>
          )}

          {!requestId && scopedRequests.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.filterRow}
            >
              {(
                [
                  { key: "all", label: `All (${scopedRequests.length})` },
                  {
                    key: "action",
                    label: `Action needed (${actionNeededCount})`,
                  },
                  { key: "mine", label: `Mine (${mineCount})` },
                ] as const
              ).map((item) => {
                const selected = filter === item.key;
                return (
                  <Pressable
                    key={item.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setFilter(item.key)}
                    style={[
                      s.filterChip,
                      {
                        borderColor: selected ? palette.primary : palette.border,
                        backgroundColor: selected
                          ? palette.primarySoft
                          : palette.surface,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        s.filterChipText,
                        { color: selected ? palette.primary : palette.muted },
                      ]}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          {requestId && scopedRequests.length === 0 ? (
            <Empty
              compact
              kind="finance"
              title="This Office petty cash request is unavailable"
            />
          ) : (
            <Card
              title="Fund requests"
              icon={<ReceiptIcon size={16} color={palette.primary} />}
              badge={`${visibleRequests.length} ${visibleRequests.length === 1 ? "item" : "items"}`}
            >
              {visibleRequests.length === 0 ? (
                <Empty
                  compact
                  kind="finance"
                  title={
                    filter === "action"
                      ? "No petty cash actions needed"
                      : filter === "mine"
                        ? "You have no petty cash requests"
                        : "No petty cash requests yet"
                  }
                />
              ) : (
                <View
                  style={[
                    s.insetGroup,
                    {
                      borderColor: palette.border,
                      backgroundColor: isDark
                        ? withOpacity(palette.background, 0.72)
                        : "#f7f9fd",
                    },
                  ]}
                >
                  {visibleRequests.map((r, index) => {
                    const specs = rowActionSpecs(r);
                    const { wf, hasActiveWorkflow, canActOnWorkflow } =
                      getWorkflowMeta(r);
                    const hasReceiptsSubmitted = [
                      "receipt_review",
                      "receipt_approved",
                      "settled",
                    ].includes(r.status);
                    const spent = Number(r.spent ?? 0);
                    const returned = computeReturnedAmount(r);
                    const hasAssignedAmountField = r.assignedAmount !== undefined;
                    const assignedAmount = Number(r.assignedAmount ?? 0);
                    const hasAssignedWork = hasAssignedAmountField
                      ? gtCentavos(assignedAmount, 0)
                      : false;
                    const unassignedAmount = fromCentavos(
                      Math.max(
                        0,
                        toCentavos(r.amount) - toCentavos(assignedAmount),
                      ),
                    );
                    const dueStatus =
                      r.status === "released"
                        ? getLiquidationDueStatus(r.liquidation_due_at)
                        : null;
                    const showQuorum = Boolean(
                      hasActiveWorkflow &&
                        wf &&
                        wf.approvalPolicy === "all_in_scope" &&
                        wf.approvalsRequired > 1,
                    );
                    const wfDueLabel =
                      r.status === "pending" && (wf?.dueAt || r.workflowDueAt)
                        ? formatManilaDateTime(
                            (wf?.dueAt || r.workflowDueAt)!,
                            "",
                          )
                        : "";
                    const showReturnBadge =
                      hasReceiptsSubmitted && gtCentavos(returned, 0);
                    const returnReceived = Boolean(
                      r.returnReceived ?? r.cash_return_received_at,
                    );
                    const showAwaitingReturnStatus =
                      r.status === "receipt_approved" &&
                      spent <= 0 &&
                      gtCentavos(returned, 0);
                    const waitingOnAssignees =
                      wf?.currentAssignees && wf.currentAssignees.length > 0
                        ? wf.currentAssignees.join(", ")
                        : wf?.targetRoleLabel || r.workflowRoleLabel || "";

                    return (
                      <View
                        key={r.id}
                        style={[
                          s.reqRow,
                          index < visibleRequests.length - 1 && {
                            borderBottomWidth: 1,
                            borderBottomColor: palette.border,
                          },
                        ]}
                      >
                        <View style={s.reqTop}>
                          <Text
                            style={[s.reqPurpose, { color: palette.text }]}
                          >
                            {r.purpose}
                          </Text>
                          <Text style={[s.reqAmt, { color: palette.text }]}>
                            {peso(r.amount)}
                          </Text>
                        </View>

                        <View style={s.reqSub}>
                          <Text style={[s.reqPerson, { color: palette.muted }]}>
                            {r.requester === actor ? "You" : r.requesterName}
                          </Text>
                          {hasActiveWorkflow && wf?.instanceId ? (
                            <ApprovalStageBadgeButton
                              entityType="office_petty_cash"
                              entityId={r.id}
                              entityTitle={r.purpose}
                              workflowState={wf}
                            />
                          ) : r.status === "pending" && r.workflowStageLabel ? (
                            <View
                              style={[
                                s.stageFallbackPill,
                                {
                                  backgroundColor: palette.warningSoft,
                                  borderColor: withOpacity(
                                    palette.warning,
                                    0.4,
                                  ),
                                },
                              ]}
                            >
                              <GitBranch size={11} color={palette.warning} />
                              <Text
                                style={[
                                  s.stageFallbackText,
                                  { color: palette.warning },
                                ]}
                              >
                                {r.workflowStageLabel}
                              </Text>
                            </View>
                          ) : showAwaitingReturnStatus ? (
                            <View
                              style={[
                                s.stageFallbackPill,
                                {
                                  backgroundColor: palette.primarySoft,
                                  borderColor: withOpacity(
                                    palette.primary,
                                    0.35,
                                  ),
                                },
                              ]}
                            >
                              <RotateCcw size={11} color={palette.primary} />
                              <Text
                                style={[
                                  s.stageFallbackText,
                                  { color: palette.primary },
                                ]}
                              >
                                Awaiting return confirmation
                              </Text>
                            </View>
                          ) : (
                            <Status
                              value={r.status}
                              domain="finance"
                              variant="pill"
                            />
                          )}
                        </View>

                        {r.status === "released" && hasAssignedAmountField && (
                          <Text
                            style={[
                              s.breakdownLine,
                              { color: palette.mutedLabel },
                            ]}
                          >
                            {hasAssignedWork
                              ? `${formatPeso(assignedAmount)} assigned to work · ${formatPeso(unassignedAmount)} unassigned`
                              : "Not assigned to any task/subtask — return unused cash"}
                          </Text>
                        )}

                        {hasReceiptsSubmitted && (
                          <Text
                            style={[
                              s.breakdownLine,
                              { color: palette.mutedLabel },
                            ]}
                          >
                            {`Spent ${formatPeso(spent)} · Returned ${formatPeso(returned)}`}
                          </Text>
                        )}

                        {dueStatus && (
                          <View
                            style={[
                              s.dueBanner,
                              {
                                backgroundColor: dueStatus.isOverdue
                                  ? palette.dangerSoft
                                  : palette.primarySoft,
                                borderColor: withOpacity(
                                  dueStatus.isOverdue
                                    ? palette.danger
                                    : palette.primary,
                                  0.35,
                                ),
                              },
                            ]}
                          >
                            <Clock3
                              size={12}
                              color={
                                dueStatus.isOverdue
                                  ? palette.danger
                                  : palette.primary
                              }
                            />
                            <Text
                              style={[
                                s.dueText,
                                {
                                  color: dueStatus.isOverdue
                                    ? palette.danger
                                    : palette.primary,
                                },
                              ]}
                            >
                              {dueStatus.label}
                            </Text>
                          </View>
                        )}

                        {showReturnBadge && (
                          <View
                            style={[
                              s.returnBadge,
                              {
                                backgroundColor:
                                  r.status === "settled"
                                    ? palette.successSoft
                                    : returnReceived
                                      ? palette.primarySoft
                                      : palette.warningSoft,
                                borderColor: withOpacity(
                                  r.status === "settled"
                                    ? palette.success
                                    : returnReceived
                                      ? palette.primary
                                      : palette.warning,
                                  0.35,
                                ),
                              },
                            ]}
                          >
                            <Text
                              style={[
                                s.returnTitle,
                                {
                                  color:
                                    r.status === "settled"
                                      ? palette.success
                                      : returnReceived
                                        ? palette.primary
                                        : palette.warning,
                                },
                              ]}
                            >
                              {r.status === "settled"
                                ? `Returned ${formatPeso(returned)} to fund`
                                : r.returnHeadFallback
                                  ? `Returning ${formatPeso(returned)} — awaiting Head fallback confirmation & settlement`
                                  : `Returning ${formatPeso(returned)} — awaiting Accounting confirmation & settlement`}
                            </Text>
                            {!!r.refund_receipt_number && (
                              <Text
                                style={[
                                  s.returnMeta,
                                  { color: palette.mutedLabel },
                                ]}
                              >
                                {`Refund OR: ${r.refund_receipt_number}${
                                  r.refund_date
                                    ? ` · ${formatManilaDate(r.refund_date, r.refund_date)}`
                                    : ""
                                }`}
                              </Text>
                            )}
                            {!!r.cash_return_receive_reference &&
                              (returnReceived || r.status === "settled") && (
                                <Text
                                  style={[
                                    s.returnMeta,
                                    { color: palette.mutedLabel },
                                  ]}
                                >
                                  {`Receiving ref: ${r.cash_return_receive_reference}${
                                    r.cashReturnReceivedByName
                                      ? ` (${r.cashReturnReceivedByName})`
                                      : ""
                                  }`}
                                </Text>
                              )}
                          </View>
                        )}

                        {r.status === "pending" &&
                          (showQuorum || wfDueLabel || wf?.targetRoleLabel) && (
                            <View style={s.wfMetaRow}>
                              {!!wf?.targetRoleLabel && (
                                <View
                                  style={[
                                    s.wfPill,
                                    {
                                      backgroundColor: palette.surface,
                                      borderColor: palette.border,
                                    },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      s.wfPillText,
                                      { color: palette.text },
                                    ]}
                                  >
                                    {wf.targetRoleLabel}
                                  </Text>
                                </View>
                              )}
                              {showQuorum && wf && (
                                <View
                                  style={[
                                    s.wfPill,
                                    {
                                      backgroundColor: palette.primarySoft,
                                      borderColor: withOpacity(
                                        palette.primary,
                                        0.35,
                                      ),
                                    },
                                  ]}
                                >
                                  <Users size={11} color={palette.primary} />
                                  <Text
                                    style={[
                                      s.wfPillText,
                                      { color: palette.primary },
                                    ]}
                                  >
                                    {`${wf.approvalsRecorded} of ${wf.approvalsRequired} approved`}
                                  </Text>
                                </View>
                              )}
                              {!!wfDueLabel && (
                                <View
                                  style={[
                                    s.wfPill,
                                    {
                                      backgroundColor: palette.surface,
                                      borderColor: palette.border,
                                    },
                                  ]}
                                >
                                  <Clock3
                                    size={11}
                                    color={palette.mutedLabel}
                                  />
                                  <Text
                                    style={[
                                      s.wfPillText,
                                      { color: palette.mutedLabel },
                                    ]}
                                  >
                                    {`Due ${wfDueLabel}`}
                                  </Text>
                                </View>
                              )}
                            </View>
                          )}

                        {Boolean(requestId && wf?.instanceId) && (
                          <ApprovalJourneyStrip
                            entityType="office_petty_cash"
                            entityId={r.id}
                            entityTitle={r.purpose}
                            compact
                          />
                        )}

                        {hasActiveWorkflow && wf && canActOnWorkflow && wf.tokenId && (
                          <View
                            style={[
                              s.wfActionWrap,
                              {
                                backgroundColor: palette.surface,
                                borderColor: palette.border,
                              },
                            ]}
                          >
                            <WorkflowActionBar
                              tokenId={wf.tokenId}
                              instanceId={wf.instanceId}
                              mode="decide"
                              canReturn={wf.canReturn}
                              canReject={wf.canReject && wfCaps.allowRejection}
                              isRequester={actor === r.requester}
                              isAdmin={isAdmin}
                              readOnly={Boolean(pending || !ready)}
                              onCompleted={async () => {
                                nativeWindow.dispatchEvent({
                                  type: "eflow:office-petty",
                                });
                                await refreshAll();
                              }}
                            />
                          </View>
                        )}

                        {hasActiveWorkflow && wf && !canActOnWorkflow && (
                          <Text
                            style={[
                              s.wfWaitingLine,
                              { color: palette.mutedLabel },
                            ]}
                          >
                            {`Waiting on: ${wf.nodeLabel || "Approval"}${
                              waitingOnAssignees ? ` (${waitingOnAssignees})` : ""
                            }${
                              wf.nextNodeLabel
                                ? ` · Next: ${wf.nextNodeLabel}`
                                : ""
                            }`}
                          </Text>
                        )}

                        {r.settlementBlocked && !canHeadFallbackSettle(r) && (
                          <View
                            style={[
                              s.blockedBanner,
                              {
                                backgroundColor: palette.dangerSoft,
                                borderColor: withOpacity(palette.danger, 0.28),
                              },
                            ]}
                          >
                            <CircleAlert
                              size={13}
                              color={palette.danger}
                              style={s.blockedIcon}
                            />
                            <Text
                              style={[
                                s.blockedText,
                                { color: palette.danger },
                              ]}
                            >
                              {r.headNotified
                                ? "Escalated to the Head. "
                                : ""}
                              Staff cannot settle their own petty cash.
                            </Text>
                          </View>
                        )}

                        {(r.receipts.length > 0 || specs.length > 0) && (
                          <View style={s.reqActions}>
                            {r.receipts.length > 0 && (
                              <View style={s.receiptChips}>
                                {r.receipts.map((receipt, i) => (
                                  <Pressable
                                    key={receipt.path}
                                    accessibilityRole="button"
                                    accessibilityLabel={`View receipt ${i + 1} for ${r.purpose}`}
                                    onPress={() => viewReceipt(receipt.path)}
                                    style={({ pressed }) => [
                                      s.receiptChip,
                                      {
                                        borderColor: palette.border,
                                        backgroundColor: pressed
                                          ? palette.primarySoft
                                          : palette.surface,
                                      },
                                    ]}
                                  >
                                    <FileText
                                      size={12.5}
                                      color={palette.primary}
                                    />
                                    <Text
                                      style={[
                                        s.receiptChipText,
                                        { color: palette.primary },
                                      ]}
                                    >
                                      {`Receipt ${i + 1}${
                                        typeof receipt.amount === "number" &&
                                        receipt.amount > 0
                                          ? ` · ${formatPeso(receipt.amount)}`
                                          : ""
                                      }`}
                                    </Text>
                                  </Pressable>
                                ))}
                              </View>
                            )}
                            {specs.length > 0 && (
                              <Row>
                                {specs.map((spec) => (
                                  <Button
                                    key={`${spec.kind}${spec.returnOnly ? ":return" : ""}:${spec.label}`}
                                    compact
                                    variant={
                                      spec.primary ? "primary" : "outline"
                                    }
                                    icon={pettyCashActionIcon(
                                      spec.kind,
                                      spec.primary
                                        ? palette.onPrimary
                                        : palette.primary,
                                    )}
                                    accessibilityLabel={spec.accessibilityLabel}
                                    onPress={() =>
                                      start(spec.kind, r, {
                                        returnOnly: spec.returnOnly,
                                      })
                                    }
                                  >
                                    {spec.label}
                                  </Button>
                                ))}
                              </Row>
                            )}
                          </View>
                        )}
                      </View>
                    );
                  })}
                </View>
              )}
            </Card>
          )}
        </>
      )}

      {Boolean(edit || pending) && (
        <OfficePettyCashSheet
          office={office}
          actor={actor}
          edit={edit}
          pending={pending}
          ready={ready}
          available={data?.available ?? 0}
          replenishable={data?.replenishable ?? 0}
          ceiling={ceiling}
          receiptLimit={receiptLimit}
          allowReceiptOverride={allowReceiptOverride}
          liquidationDueDays={liquidationDueDays}
          busy={action.busy}
          actionError={action.error}
          onRunAction={action.run}
          onExecute={execute}
          onClose={() => {
            if (!pending && !action.busy) {
              action.clear();
              setEdit(undefined);
            }
          }}
        />
      )}

      {!edit && !pending && !!action.error && (
        <ErrorState context="action" error={action.error} />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { gap: 12 },
  heroCard: {
    borderRadius: 22,
    padding: 14,
    borderWidth: 1,
    gap: 11,
  },
  heroEyebrow: {
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: "rgba(255,255,255,0.75)",
  },
  heroSub: {
    fontSize: 12,
    lineHeight: 16,
    color: "rgba(255,255,255,0.84)",
    marginTop: 2,
  },
  heroPods: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  heroPod: {
    flex: 1,
    minWidth: 140,
    borderRadius: 15,
    paddingVertical: 9,
    paddingHorizontal: 10,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  heroPodBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  podCopy: { flex: 1, minWidth: 0 },
  podLabel: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.5,
    textTransform: "uppercase",
    color: "rgba(255,255,255,0.74)",
  },
  podValue: {
    fontSize: 14,
    fontWeight: "800",
    color: "#ffffff",
    fontVariant: ["tabular-nums"],
  },
  heroPills: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  heroMicroPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
  },
  heroMicroPillWarn: {
    backgroundColor: "rgba(251,191,36,0.22)",
    borderColor: "rgba(251,191,36,0.38)",
  },
  heroMicroText: {
    fontSize: 11.5,
    fontWeight: "600",
    color: "rgba(255,255,255,0.94)",
    fontVariant: ["tabular-nums"],
  },
  topActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  topActionBtn: {
    flex: 1,
    minWidth: 140,
  },
  filterRow: {
    flexDirection: "row",
    gap: 7,
    paddingVertical: 1,
  },
  filterChip: {
    paddingHorizontal: 12,
    minHeight: 34,
    justifyContent: "center",
    borderRadius: 18,
    borderWidth: 1,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: "700",
  },
  insetGroup: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  reqRow: {
    padding: 12,
    gap: 7,
  },
  reqTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  reqPurpose: {
    fontSize: 14,
    fontWeight: "700",
    lineHeight: 19,
    flex: 1,
  },
  reqAmt: {
    fontSize: 14.5,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  reqSub: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    flexWrap: "wrap",
  },
  reqPerson: {
    fontSize: 12.5,
    fontWeight: "500",
  },
  breakdownLine: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  stageFallbackPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  stageFallbackText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  dueBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  dueText: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  returnBadge: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 2,
  },
  returnTitle: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "700",
  },
  returnMeta: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "500",
  },
  wfMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  wfPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  wfPillText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  wfActionWrap: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
  },
  wfWaitingLine: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
  },
  blockedBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  blockedIcon: {
    marginTop: 2,
    flexShrink: 0,
  },
  blockedText: {
    fontSize: 12,
    lineHeight: 16,
    flex: 1,
  },
  reqActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    flexWrap: "wrap",
    marginTop: 2,
  },
  receiptChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  receiptChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    minHeight: 32,
    borderRadius: 999,
    borderWidth: 1,
  },
  receiptChipText: {
    fontSize: 12,
    fontWeight: "600",
  },
});
