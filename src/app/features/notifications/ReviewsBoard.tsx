import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import AlertTriangle from "lucide-react-native/icons/triangle-alert";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import ClipboardCheck from "lucide-react-native/icons/clipboard-check";
import Clock from "lucide-react-native/icons/clock";
import FolderKanban from "lucide-react-native/icons/folder-kanban";
import GitBranch from "lucide-react-native/icons/git-branch";
import ShieldCheck from "lucide-react-native/icons/shield-check";
import Users from "lucide-react-native/icons/users";
import { Card, PageHeader } from "../../components/ui";
import { FilterChip } from "../../components/ui/FilterChip";
import { SearchField } from "../../components/ui/Fields";
import { Text } from "../../components/ui/Typography";
import { useAppearance, useTheme } from "../../components/ui/Appearance";
import { withOpacity } from "../../components/ui/theme";

export type ReviewKind =
  | "all"
  | "task"
  | "subtask"
  | "project"
  | "financial"
  | "request"
  | "personal";

export const reviewKinds: { kind: ReviewKind; label: string }[] = [
  { kind: "all", label: "All" },
  { kind: "task", label: "Tasks" },
  { kind: "subtask", label: "Subtasks" },
  { kind: "project", label: "Projects" },
  { kind: "financial", label: "Financial" },
  { kind: "request", label: "Requests" },
  { kind: "personal", label: "Personal" },
];

export type DecisionItem = {
  key: string;
  kind: Exclude<ReviewKind, "all">;
  title: string;
  context: string;
  cashBlocked?: boolean;
  workflowStage?: string;
  workflowQuorum?: string;
  workflowAmountLabel?: string;
  workflowDueLabel?: string;
  workflowOverdue?: boolean;
};

export function ReviewsHeader({
  totalCount,
  showBack,
  onBack,
}: {
  totalCount: number;
  showBack: boolean;
  onBack: () => void;
}) {
  return (
    <PageHeader
      title="Reviews"
      subtitle={
        totalCount === 0
          ? "All assigned reviews handled"
          : `${totalCount} ${totalCount === 1 ? "decision" : "decisions"} awaiting your check`
      }
      onBack={showBack ? onBack : undefined}
      backHint="Returns to Home"
    />
  );
}

export function ReviewsSummaryHero({ items }: { items: DecisionItem[] }) {
  const palette = useTheme();
  const { isDark } = useAppearance();
  const { fontScale, width } = useWindowDimensions();
  const stacked = fontScale > 1.35 || width < 320;

  const taskCount = items.filter((d) => d.kind === "task").length;
  const subtaskCount = items.filter((d) => d.kind === "subtask").length;
  const projectCount = items.filter((d) => d.kind === "project").length;
  const requestCount = items.filter((d) => d.kind === "request").length;
  const personalCount = items.filter((d) => d.kind === "personal").length;
  const workCount =
    taskCount + subtaskCount + projectCount + requestCount + personalCount;
  const financialCount = items.filter((d) => d.kind === "financial").length;

  const workParts = [
    taskCount ? `${taskCount} ${taskCount === 1 ? "task" : "tasks"}` : null,
    subtaskCount
      ? `${subtaskCount} ${subtaskCount === 1 ? "subtask" : "subtasks"}`
      : null,
    projectCount
      ? `${projectCount} ${projectCount === 1 ? "project" : "projects"}`
      : null,
    requestCount
      ? `${requestCount} ${requestCount === 1 ? "request" : "requests"}`
      : null,
    personalCount ? `${personalCount} personal` : null,
  ].filter(Boolean);

  return (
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
      <View style={[s.heroSplit, stacked && s.heroStacked]}>
        <View style={s.heroCol}>
          <Text style={s.heroK}>WORK REVIEWS</Text>
          <Text style={s.heroV}>{workCount}</Text>
          <Text style={s.heroSub}>
            {workParts.length ? workParts.join(" · ") : "Nothing pending"}
          </Text>
        </View>
        <View style={stacked ? s.heroDividerHorizontal : s.heroDivider} />
        <View style={s.heroCol}>
          <Text style={s.heroK}>FINANCIAL REVIEWS</Text>
          <Text style={s.heroV}>{financialCount}</Text>
          <Text style={s.heroSub}>
            {financialCount === 0
              ? "None pending"
              : `${financialCount} ${financialCount === 1 ? "financial item" : "financial items"}`}
          </Text>
        </View>
      </View>
    </LinearGradient>
  );
}

export function ReviewsFilterBar({
  items,
  reviewKind,
  onSelectKind,
  searchText,
  onChangeSearch,
}: {
  items: DecisionItem[];
  reviewKind: ReviewKind;
  onSelectKind: (kind: ReviewKind) => void;
  searchText: string;
  onChangeSearch: (text: string) => void;
}) {
  const countFor = (kind: ReviewKind) =>
    kind === "all" ? items.length : items.filter((d) => d.kind === kind).length;

  return (
    <View style={s.filterCluster}>
      <SearchField
        value={searchText}
        onChange={onChangeSearch}
        placeholder="Search reviews"
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={s.tabsRow}
      >
        {reviewKinds.map(({ kind, label }) => (
          <FilterChip
            key={kind}
            label={label}
            count={countFor(kind)}
            showZeroCount
            selected={reviewKind === kind}
            accessibilityLabel={
              kind === "all" ? "All reviews" : `${label} reviews`
            }
            onPress={() => onSelectKind(kind)}
          />
        ))}
      </ScrollView>
    </View>
  );
}

function ReviewKindPill({
  kind,
  cashBlocked,
}: {
  kind: DecisionItem["kind"];
  cashBlocked?: boolean;
}) {
  const palette = useTheme();
  if (cashBlocked) {
    return (
      <View style={[s.catPill, { backgroundColor: palette.warningSoft }]}>
        <Clock size={11} color={palette.warning} />
        <Text style={[s.catText, { color: palette.warning }]}>
          Waiting cash
        </Text>
      </View>
    );
  }
  const spec =
    kind === "financial"
      ? {
          label: "Financial",
          bg: palette.successSoft,
          fg: palette.success,
          Icon: ShieldCheck,
        }
      : kind === "project"
        ? {
            label: "Project",
            bg: palette.primarySoft,
            fg: palette.primary,
            Icon: FolderKanban,
          }
        : kind === "request"
          ? {
              label: "Request",
              bg: palette.blueSoft,
              fg: palette.blue,
              Icon: GitBranch,
            }
          : kind === "personal"
            ? {
                label: "Personal",
                bg: palette.blueSoft,
                fg: palette.blue,
                Icon: undefined,
              }
            : {
                label: kind === "subtask" ? "Subtask" : "Task",
                bg: palette.reviewSoft,
                fg: palette.review,
                Icon: undefined,
              };
  return (
    <View style={[s.catPill, { backgroundColor: spec.bg }]}>
      {spec.Icon && <spec.Icon size={11} color={spec.fg} />}
      <Text style={[s.catText, { color: spec.fg }]}>{spec.label}</Text>
    </View>
  );
}

export function ReviewsQueueCard<T extends DecisionItem>({
  items,
  onOpen,
}: {
  items: T[];
  onOpen: (item: T) => void;
}) {
  const palette = useTheme();
  const { isDark } = useAppearance();
  const insetBg = isDark ? withOpacity(palette.background, 0.72) : "#f7f9fd";

  return (
    <Card
      title="Awaiting your review"
      icon={<ClipboardCheck size={16} color={palette.primary} />}
      badge={`${items.length} pending`}
    >
      <View style={s.rowsList}>
        {items.map((decision) => {
          const hasWorkflowMeta = Boolean(
            decision.workflowStage ||
              decision.workflowQuorum ||
              decision.workflowAmountLabel ||
              decision.workflowDueLabel,
          );
          return (
            <Pressable
              key={decision.key}
              accessibilityRole="button"
              accessibilityLabel={decision.title}
              accessibilityHint={decision.context}
              onPress={() => onOpen(decision)}
              style={({ pressed }) => [
                s.insetRow,
                {
                  backgroundColor: pressed ? palette.primarySoft : insetBg,
                  borderColor: palette.border,
                },
              ]}
            >
              <View style={s.rowLine1}>
                <Text style={[s.rowTitle, { color: palette.text }]}>
                  {decision.title}
                </Text>
                <ChevronRight size={16} color={palette.mutedLabel} />
              </View>
              <View style={s.rowLine2}>
                <Text style={[s.rowCtx, { color: palette.mutedLabel }]}>
                  {decision.context}
                </Text>
                <ReviewKindPill
                  kind={decision.kind}
                  cashBlocked={decision.cashBlocked}
                />
              </View>
              {hasWorkflowMeta && (
                <View style={s.wfMetaRow}>
                  {Boolean(decision.workflowStage) && (
                    <View
                      style={[
                        s.wfPill,
                        {
                          backgroundColor: palette.primarySoft,
                          borderColor: withOpacity(palette.primary, 0.3),
                        },
                      ]}
                    >
                      <GitBranch size={10.5} color={palette.primary} />
                      <Text
                        style={[s.wfPillText, { color: palette.primary }]}
                      >
                        {decision.workflowStage}
                      </Text>
                    </View>
                  )}
                  {Boolean(decision.workflowQuorum) && (
                    <View
                      style={[
                        s.wfPill,
                        {
                          backgroundColor: palette.blueSoft,
                          borderColor: withOpacity(palette.blue, 0.3),
                        },
                      ]}
                    >
                      <Users size={10.5} color={palette.blue} />
                      <Text style={[s.wfPillText, { color: palette.blue }]}>
                        {decision.workflowQuorum}
                      </Text>
                    </View>
                  )}
                  {Boolean(decision.workflowAmountLabel) && (
                    <View
                      style={[
                        s.wfPill,
                        {
                          backgroundColor: palette.warningSoft,
                          borderColor: withOpacity(palette.warning, 0.35),
                        },
                      ]}
                    >
                      <Text
                        style={[s.wfPillText, { color: palette.warning }]}
                      >
                        {decision.workflowAmountLabel}
                      </Text>
                    </View>
                  )}
                  {Boolean(decision.workflowDueLabel) && (
                    <View
                      style={[
                        s.wfPill,
                        {
                          backgroundColor: decision.workflowOverdue
                            ? palette.dangerSoft
                            : palette.surface,
                          borderColor: decision.workflowOverdue
                            ? withOpacity(palette.danger, 0.4)
                            : palette.border,
                        },
                      ]}
                    >
                      {decision.workflowOverdue ? (
                        <AlertTriangle size={10.5} color={palette.danger} />
                      ) : (
                        <Clock size={10.5} color={palette.muted} />
                      )}
                      <Text
                        style={[
                          s.wfPillText,
                          {
                            color: decision.workflowOverdue
                              ? palette.danger
                              : palette.muted,
                          },
                        ]}
                      >
                        {decision.workflowDueLabel}
                      </Text>
                    </View>
                  )}
                </View>
              )}
            </Pressable>
          );
        })}
      </View>
    </Card>
  );
}

const s = StyleSheet.create({
  heroCard: {
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 15,
    borderWidth: 1,
  },
  heroSplit: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 14,
  },
  heroStacked: {
    flexDirection: "column",
    gap: 12,
  },
  heroCol: {
    flex: 1,
    gap: 3,
  },
  heroK: {
    color: "rgba(255, 255, 255, 0.72)",
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.7,
    lineHeight: 14,
  },
  heroV: {
    color: "#ffffff",
    fontSize: 28,
    fontWeight: "800",
    lineHeight: 33,
    letterSpacing: -0.6,
  },
  heroSub: {
    color: "rgba(255, 255, 255, 0.8)",
    fontSize: 12,
    lineHeight: 16,
  },
  heroDivider: {
    width: 1,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
  },
  heroDividerHorizontal: {
    height: 1,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
  },
  filterCluster: {
    gap: 8,
  },
  tabsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingRight: 8,
  },
  rowsList: {
    gap: 8,
  },
  insetRow: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 6,
  },
  rowLine1: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  rowTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "700",
    flex: 1,
  },
  rowLine2: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  rowCtx: {
    fontSize: 12,
    lineHeight: 16,
    flex: 1,
    minWidth: 120,
  },
  catPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
  },
  catText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "700",
  },
  wfMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
  },
  wfPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    maxWidth: "100%",
  },
  wfPillText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    flexShrink: 1,
  },
});
