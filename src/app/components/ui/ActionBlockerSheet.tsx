import { useMemo, useState, type ReactNode } from "react";
import { Pressable, StyleSheet } from "react-native";
import Clock3 from "lucide-react-native/icons/clock-3";
import OctagonAlert from "lucide-react-native/icons/octagon-alert";
import RefreshCw from "lucide-react-native/icons/refresh-cw";
import ShieldAlert from "lucide-react-native/icons/shield-alert";
import UserCheck from "lucide-react-native/icons/user-check";
import Wallet from "lucide-react-native/icons/wallet";
import X from "lucide-react-native/icons/x";
import { useAppearance, useTheme } from "./Appearance";
import { Button } from "./Button";
import { DetailGroup, LabelValue, Notice } from "./Screen";
import { Sheet } from "./Sheet";
import { View } from "./Primitives";
import { Text } from "./Typography";
import { withOpacity } from "./theme";
import { isCalendarDate } from "../../../core/web/app/shared/calendarDates";
import {
  formatManilaDate,
  formatManilaDateTime,
} from "../../../core/web/app/shared/calendarDisplay";
import { formatPeso } from "../../../core/web/app/shared/currency";
import {
  BLOCKER_CATEGORY_META,
  normalizeBlockers,
} from "../../../core/web/app/components/ui/action-blockers/classifyBlocker";
import type {
  ActionBlockerCategory,
  ActionBlockerInput,
  ActionBlockerItem,
} from "../../../core/web/app/components/ui/action-blockers/types";

function formatBlockerDue(dueAt: string | number): string {
  if (typeof dueAt === "number") {
    return formatManilaDateTime(dueAt, String(dueAt));
  }
  if (isCalendarDate(dueAt)) {
    return formatManilaDate(dueAt, dueAt);
  }
  return formatManilaDateTime(dueAt, dueAt);
}

function CategoryIcon({
  category,
  color,
}: {
  category: ActionBlockerCategory;
  color: string;
}) {
  switch (category) {
    case "head_approval":
    case "lead_review":
    case "partner_approval":
    case "admin_approval":
      return <UserCheck size={15} color={color} />;
    case "accounting_approval":
    case "financial_gate":
      return <Wallet size={15} color={color} />;
    case "separation_of_duties":
    case "permission":
      return <ShieldAlert size={15} color={color} />;
    case "dependency":
      return <Clock3 size={15} color={color} />;
    default:
      return <OctagonAlert size={15} color={color} />;
  }
}

export interface ActionBlockerSheetProps {
  open: boolean;
  actionLabel: string;
  blockers: ActionBlockerInput;
  onClose: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
}

/**
 * Native bottom sheet detailing every active blocker preventing a guarded
 * workflow, financial, or closeout action — explaining *why* it is blocked
 * and *who* is currently holding it (`classifyBlocker.ts`).
 */
export function ActionBlockerSheet({
  open,
  actionLabel,
  blockers,
  onClose,
  onRefresh,
  refreshing = false,
}: ActionBlockerSheetProps) {
  const palette = useTheme();
  const { isDark } = useAppearance();
  const normalized = useMemo<ActionBlockerItem[]>(
    () => normalizeBlockers(blockers),
    [blockers],
  );

  if (!open) return null;

  const normalizedAction = actionLabel.trim() || "this action";
  const count = normalized.length;
  const insetSurface = isDark
    ? withOpacity(palette.background, 0.72)
    : "#f7f9fd";

  return (
    <Sheet
      open={open}
      title={`Action blocked: ${normalizedAction}`}
      description={
        count === 1
          ? "1 blocker must be resolved before you can continue."
          : `${count} blockers must be resolved before you can continue.`
      }
      busy={refreshing}
      onClose={onClose}
      footer={
        <View style={s.footerActions}>
          {onRefresh && (
            <Button
              variant="outline"
              icon={<RefreshCw size={15} color={palette.primary} />}
              busy={refreshing}
              disabled={refreshing}
              onPress={onRefresh}
            >
              Recheck blockers
            </Button>
          )}
          <Button
            icon={<X size={15} color={palette.onPrimary} />}
            disabled={refreshing}
            onPress={onClose}
          >
            Got it
          </Button>
        </View>
      }
    >
      {count === 0 ? (
        <Notice tone="success">
          No active blockers remain for {normalizedAction}.
        </Notice>
      ) : (
        <View style={s.list}>
          {normalized.map((blocker) => {
            const meta = BLOCKER_CATEGORY_META[blocker.category];
            const waitingOn = blocker.waitingOn || meta?.defaultWaitingOn;
            const statusTag = blocker.statusLabel || meta?.badge;
            const isDanger =
              blocker.category === "separation_of_duties" ||
              blocker.category === "permission" ||
              blocker.category === "validation";
            const accent = isDanger ? palette.danger : palette.warning;
            const accentSoft = isDanger
              ? palette.dangerSoft
              : palette.warningSoft;

            return (
              <View
                key={blocker.id}
                style={[
                  s.card,
                  {
                    backgroundColor: insetSurface,
                    borderColor: palette.border,
                  },
                ]}
              >
                <View style={s.cardTop}>
                  <View
                    style={[
                      s.iconBadge,
                      { backgroundColor: accentSoft },
                    ]}
                  >
                    <CategoryIcon category={blocker.category} color={accent} />
                  </View>
                  <View style={s.cardHeading}>
                    <Text style={[s.cardTitle, { color: palette.text }]}>
                      {blocker.title}
                    </Text>
                    {!!statusTag && (
                      <View
                        style={[
                          s.tagPill,
                          {
                            backgroundColor: accentSoft,
                            borderColor: withOpacity(accent, 0.28),
                          },
                        ]}
                      >
                        <Text style={[s.tagText, { color: accent }]}>
                          {statusTag}
                        </Text>
                      </View>
                    )}
                  </View>
                </View>

                {!!blocker.detail && blocker.detail !== blocker.title && (
                  <Text style={[s.detail, { color: palette.muted }]}>
                    {blocker.detail}
                  </Text>
                )}

                {(waitingOn ||
                  (typeof blocker.amount === "number" &&
                    Number.isFinite(blocker.amount)) ||
                  blocker.dueAt != null) && (
                  <DetailGroup inset={false}>
                    {!!waitingOn && (
                      <LabelValue label="Waiting on" value={waitingOn} />
                    )}
                    {typeof blocker.amount === "number" &&
                      Number.isFinite(blocker.amount) && (
                        <LabelValue
                          label="Amount"
                          value={formatPeso(blocker.amount)}
                        />
                      )}
                    {blocker.dueAt != null && (
                      <LabelValue
                        label="Due (Asia/Manila)"
                        value={formatBlockerDue(blocker.dueAt)}
                      />
                    )}
                  </DetailGroup>
                )}
              </View>
            );
          })}
        </View>
      )}
    </Sheet>
  );
}

export interface ActionBlockerGroupProps {
  actionLabel: string;
  blockers?: ActionBlockerInput;
  busy?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
  children: ReactNode;
}

/**
 * Wraps any guarded native action button and pairs it with a high-contrast
 * blocker explainer trigger ONLY when real blockers exist (`!busy && count > 0`).
 */
export function ActionBlockerGroup({
  actionLabel,
  blockers,
  busy = false,
  onRefresh,
  refreshing = false,
  children,
}: ActionBlockerGroupProps) {
  const palette = useTheme();
  const [open, setOpen] = useState(false);
  const normalized = useMemo(
    () => (busy ? [] : normalizeBlockers(blockers)),
    [busy, blockers],
  );

  if (normalized.length === 0) {
    return <>{children}</>;
  }

  return (
    <View style={s.group}>
      {children}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Why ${actionLabel} is blocked (${normalized.length})`}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          s.trigger,
          {
            backgroundColor: pressed
              ? withOpacity(palette.danger, 0.16)
              : palette.dangerSoft,
            borderColor: withOpacity(palette.danger, 0.32),
          },
        ]}
      >
        <OctagonAlert size={14} color={palette.danger} />
        <Text style={[s.triggerText, { color: palette.danger }]}>
          Why is this blocked? ({normalized.length})
        </Text>
      </Pressable>
      <ActionBlockerSheet
        open={open}
        actionLabel={actionLabel}
        blockers={normalized}
        onClose={() => setOpen(false)}
        onRefresh={onRefresh}
        refreshing={refreshing}
      />
    </View>
  );
}

const s = StyleSheet.create({
  group: {
    gap: 8,
  },
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 10,
    minHeight: 40,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  triggerText: {
    fontSize: 13,
    fontWeight: "700",
  },
  list: {
    gap: 10,
  },
  card: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 13,
    gap: 8,
  },
  cardTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  iconBadge: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  cardHeading: {
    flex: 1,
    gap: 5,
    minWidth: 0,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: "700",
  },
  tagPill: {
    alignSelf: "flex-start",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  tagText: {
    fontSize: 11,
    fontWeight: "700",
  },
  detail: {
    fontSize: 13,
    lineHeight: 18,
  },
  footerActions: {
    gap: 8,
  },
});
