import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Switch } from "react-native";
import Activity from "lucide-react-native/icons/activity";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import ChevronUp from "lucide-react-native/icons/chevron-up";
import TriangleAlert from "lucide-react-native/icons/triangle-alert";
import Users from "lucide-react-native/icons/users";
import {
  Button,
  DetailGroup,
  Field,
  LabelValue,
  withOpacity,
} from "../../components/ui";
import { View } from "../../components/ui/Primitives";
import { Text } from "../../components/ui/Typography";
import { useAppearance, useTheme } from "../../components/ui/Appearance";
import { useFacts } from "../../shared/useFacts";
import {
  DEFAULT_WORKLOAD_THRESHOLDS,
  type MemberWorkloadSummary,
  type OverloadOverrideState,
  type ProposedAssignmentRole,
  type WorkloadThresholds,
} from "../../../core/web/app/features/workload/types";
import {
  OVERLOAD_OVERRIDE_MAX_CHARS,
  formatCapacityPercent,
  overloadOverrideValidationError,
  projectMemberWorkload,
  toCapacityPercent,
  workloadTierLabel,
} from "../../../core/web/app/features/workload/selectors/workloadProjection";
import {
  fetchMemberWorkloadDetail,
  fetchOfficeWorkloadSummary,
} from "../../../core/web/app/features/workload/services/workloadService";

/**
 * Formats a concise capacity badge string for native `Choice` candidate descriptions
 * while keeping `option.label` strictly as the teammate's name.
 */
export function workloadOptionDescription(
  summary: MemberWorkloadSummary | undefined,
  existingDescription?: string,
): string | undefined {
  if (!summary) return existingDescription;
  const pct = formatCapacityPercent(summary.utilizationPercent);
  const tierText = workloadTierLabel(summary.tier, summary.utilizationPercent);
  const badge = `${tierText} · ${pct} capacity`;
  return existingDescription ? `${existingDescription} · ${badge}` : badge;
}

/**
 * Reads live Office workload summaries (`get_office_workload_summary`) via `useFacts`,
 * failing soft to an empty map + default thresholds when offline or unavailable.
 */
export function useNativeOfficeWorkload(
  orgId: string | null | undefined,
  enabled: boolean,
) {
  const facts = useFacts(
    `office-workload:${orgId || ""}`,
    async () => {
      try {
        return await fetchOfficeWorkloadSummary(orgId || null);
      } catch {
        return {
          orgId: orgId || null,
          thresholds: DEFAULT_WORKLOAD_THRESHOLDS,
          members: [],
          calculatedAt: new Date().toISOString(),
        };
      }
    },
    Boolean(enabled && orgId),
  );

  const byUserId = useMemo(() => {
    const map = new Map<string, MemberWorkloadSummary>();
    for (const member of facts.data?.members ?? []) {
      map.set(member.userId, member);
    }
    return map;
  }, [facts.data?.members]);

  return {
    byUserId,
    members: facts.data?.members ?? [],
    thresholds: facts.data?.thresholds ?? DEFAULT_WORKLOAD_THRESHOLDS,
    loading: facts.loading,
    refresh: facts.refresh,
  };
}

export interface WorkloadOverloadCardProps {
  userId?: string | null;
  orgId?: string | null;
  summary?: MemberWorkloadSummary;
  thresholds: WorkloadThresholds;
  proposedRole: ProposedAssignmentRole;
  alreadyAssignedInRole?: boolean;
  excludedAlternativeIds?: readonly string[];
  override: OverloadOverrideState;
  onOverrideChange: (next: OverloadOverrideState) => void;
  onSwitchMember?: (userId: string) => void;
  showValidation?: boolean;
  disabled?: boolean;
}

/**
 * Native capacity warning and audited overload override panel matching Web's
 * `OverloadMitigationPanel` (`aa864d0e`). Renders when a candidate's projected
 * workload reaches `heavy` or `overloaded` (`>= 100%` capacity or threshold limit).
 */
export function WorkloadOverloadCard({
  userId,
  orgId,
  summary,
  thresholds,
  proposedRole,
  alreadyAssignedInRole = false,
  excludedAlternativeIds = [],
  override,
  onOverrideChange,
  onSwitchMember,
  showValidation = false,
  disabled = false,
}: WorkloadOverloadCardProps) {
  const palette = useTheme();
  const { isDark } = useAppearance();

  const projection = useMemo(
    () =>
      projectMemberWorkload(summary, proposedRole, thresholds, {
        alreadyAssignedInRole,
      }),
    [summary, proposedRole, thresholds, alreadyAssignedInRole],
  );

  const isOverloaded = projection?.projectedTier === "overloaded";
  const isHeavy = projection?.projectedTier === "heavy";
  const shouldDisplay = Boolean(
    userId && summary && projection && (isOverloaded || isHeavy),
  );

  const [expanded, setExpanded] = useState(Boolean(isOverloaded));
  useEffect(() => {
    setExpanded(Boolean(isOverloaded));
  }, [userId, isOverloaded]);

  const detail = useFacts(
    `member-workload-detail:${orgId || ""}:${userId || ""}`,
    async () => {
      try {
        return await fetchMemberWorkloadDetail(userId!, orgId || null);
      } catch {
        return null;
      }
    },
    Boolean(shouldDisplay && expanded && userId && onSwitchMember),
  );

  if (!shouldDisplay || !summary || !projection) return null;

  const excludedSet = new Set(excludedAlternativeIds);
  const alternatives = (detail.data?.alternatives ?? []).filter(
    (alt) => alt.userId !== userId && !excludedSet.has(alt.userId),
  );
  const overrideError = showValidation
    ? overloadOverrideValidationError(projection, override)
    : "";

  const currentPct = toCapacityPercent(
    projection.currentPoints,
    thresholds.overloadPoints,
  );
  const projectedPct = projection.projectedUtilizationPercent;
  const addedPct = Math.max(0, projectedPct - currentPct);

  const accent = isOverloaded ? palette.danger : palette.warning;
  const accentSoft = isOverloaded ? palette.dangerSoft : palette.warningSoft;
  const surfaceBg = isDark
    ? withOpacity(accent, 0.14)
    : withOpacity(accent, 0.06);

  const totalProjects =
    summary.activeProjectsLed +
    summary.planningProjectsLed +
    (summary.projectMemberships ?? 0);
  const totalTasks = summary.taskLeads + summary.taskContributions;
  const totalSubtasks = summary.subtaskLeads + summary.subtaskContributions;
  const deadlineLabel =
    summary.overdueCount > 0
      ? `${summary.overdueCount} overdue`
      : summary.dueSoonCount > 0
        ? `${summary.dueSoonCount} due soon`
        : "On track";

  const currentFillPct = Math.min(100, currentPct);
  const addedFillPct = Math.min(100 - currentFillPct, addedPct);

  return (
    <View
      accessibilityRole="alert"
      accessibilityLabel={`Workload notice for ${summary.fullName}`}
      style={[
        s.card,
        {
          backgroundColor: surfaceBg,
          borderColor: withOpacity(accent, 0.35),
        },
      ]}
    >
      <View style={s.header}>
        <View style={s.identity}>
          <View style={s.headlineRow}>
            {isOverloaded ? (
              <TriangleAlert size={15} color={accent} />
            ) : (
              <Activity size={15} color={accent} />
            )}
            <Text style={[s.name, { color: palette.text }]}>
              {summary.fullName}
            </Text>
            <View
              style={[
                s.tierPill,
                {
                  backgroundColor: accentSoft,
                  borderColor: withOpacity(accent, 0.32),
                },
              ]}
            >
              <Text style={[s.tierText, { color: accent }]}>
                {workloadTierLabel(projection.projectedTier, projectedPct)}
              </Text>
            </View>
          </View>
          <Text style={[s.deltaText, { color: palette.muted }]}>
            {addedPct > 0
              ? `${formatCapacityPercent(currentPct)} → ${formatCapacityPercent(projectedPct)} capacity (+${formatCapacityPercent(addedPct)} as ${projection.roleLabel})`
              : `${formatCapacityPercent(currentPct)} capacity across active work`}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            expanded ? "Hide workload details" : "Show workload details"
          }
          onPress={() => setExpanded((prev) => !prev)}
          style={s.toggleBtn}
        >
          {expanded ? (
            <ChevronUp size={16} color={palette.mutedLabel} />
          ) : (
            <ChevronDown size={16} color={palette.mutedLabel} />
          )}
        </Pressable>
      </View>

      <View
        style={[
          s.meterTrack,
          { backgroundColor: withOpacity(palette.border, 0.6) },
        ]}
      >
        <View
          style={[
            s.meterFill,
            { width: `${currentFillPct}%`, backgroundColor: accent },
          ]}
        />
        {addedFillPct > 0 && (
          <View
            style={[
              s.meterFill,
              {
                width: `${addedFillPct}%`,
                backgroundColor: withOpacity(accent, 0.45),
              },
            ]}
          />
        )}
      </View>

      {projection.reasons.length > 0 && (
        <View style={s.reasonList}>
          {projection.reasons.map((reason) => (
            <Text key={reason} style={[s.reasonItem, { color: accent }]}>
              • {reason}
            </Text>
          ))}
        </View>
      )}

      {expanded && (
        <DetailGroup inset={false}>
          <LabelValue label="Active projects" value={String(totalProjects)} />
          <LabelValue label="Active tasks" value={String(totalTasks)} />
          <LabelValue label="Active subtasks" value={String(totalSubtasks)} />
          <LabelValue
            label="Deadlines"
            value={deadlineLabel}
            tone={summary.overdueCount > 0 ? "danger" : "neutral"}
          />
        </DetailGroup>
      )}

      {expanded && onSwitchMember && alternatives.length > 0 && (
        <View style={s.alternatives}>
          <View style={s.altHeader}>
            <Users size={13} color={palette.primary} />
            <Text style={[s.altTitle, { color: palette.text }]}>
              Lighter-loaded teammates
            </Text>
          </View>
          {alternatives.slice(0, 3).map((alt) => (
            <View
              key={alt.userId}
              style={[
                s.altRow,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                },
              ]}
            >
              <View style={s.altMeta}>
                <Text style={[s.altName, { color: palette.text }]}>
                  {alt.fullName}
                </Text>
                <Text style={[s.altCap, { color: palette.mutedLabel }]}>
                  {workloadTierLabel(alt.tier, alt.utilizationPercent)} ·{" "}
                  {formatCapacityPercent(alt.utilizationPercent)} capacity
                </Text>
              </View>
              <Button
                variant="outline"
                compact
                disabled={disabled}
                onPress={() => onSwitchMember(alt.userId)}
              >
                Switch
              </Button>
            </View>
          ))}
        </View>
      )}

      {projection.requiresOverride && (
        <View
          style={[
            s.overrideBox,
            {
              backgroundColor: palette.surface,
              borderColor: withOpacity(palette.danger, 0.3),
            },
          ]}
        >
          <View style={s.ackRow}>
            <Text style={[s.ackText, { color: palette.text }]}>
              I reviewed {summary.fullName}’s workload and still need to assign
              them as {projection.roleLabel}.
            </Text>
            <Switch
              accessibilityLabel={`Confirm workload override for ${summary.fullName}`}
              value={override.acknowledged}
              disabled={disabled}
              onValueChange={(acknowledged) =>
                onOverrideChange({ ...override, acknowledged })
              }
              trackColor={{ false: palette.border, true: palette.danger }}
            />
          </View>
          <Field
            label={`Reason for workload override (${summary.fullName})`}
            required
            multiline
            editable={!disabled}
            maxLength={OVERLOAD_OVERRIDE_MAX_CHARS}
            showCount
            value={override.reason}
            onChangeText={(reason) =>
              onOverrideChange({ ...override, reason })
            }
            placeholder="Explain why this assignment is necessary (min. 10 characters)"
            error={overrideError || undefined}
          />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  identity: {
    flex: 1,
    gap: 4,
    minWidth: 0,
  },
  headlineRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  name: {
    fontSize: 14,
    fontWeight: "700",
  },
  tierPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  tierText: {
    fontSize: 11,
    fontWeight: "700",
  },
  deltaText: {
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  toggleBtn: {
    padding: 4,
  },
  meterTrack: {
    height: 7,
    borderRadius: 999,
    overflow: "hidden",
    flexDirection: "row",
  },
  meterFill: {
    height: "100%",
  },
  reasonList: {
    gap: 3,
  },
  reasonItem: {
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 16,
  },
  alternatives: {
    gap: 6,
  },
  altHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  altTitle: {
    fontSize: 12.5,
    fontWeight: "700",
  },
  altRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  altMeta: {
    flex: 1,
    gap: 2,
  },
  altName: {
    fontSize: 13,
    fontWeight: "700",
  },
  altCap: {
    fontSize: 11.5,
    fontVariant: ["tabular-nums"],
  },
  overrideBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    gap: 10,
  },
  ackRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  ackText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: "600",
  },
});
