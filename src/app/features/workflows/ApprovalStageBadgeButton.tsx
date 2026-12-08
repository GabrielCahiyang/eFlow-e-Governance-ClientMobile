import { useState } from "react";
import {
  Pressable,
  StyleSheet,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import GitBranch from "lucide-react-native/icons/git-branch";
import { radius, withOpacity } from "../../components/ui";
import { useTheme } from "../../components/ui/Appearance";
import { Text } from "../../components/ui/Typography";
import type {
  WorkflowActiveEntityState,
  WorkflowFinancialSettlementSummary,
} from "../../../core/web/app/features/workflows/types";
import { ApprovalFlowTrackerSheet } from "./ApprovalFlowTrackerSheet";

export interface ApprovalStageBadgeButtonProps {
  entityType: string;
  entityId: string;
  entityTitle?: string;
  workflowState?: WorkflowActiveEntityState | null;
  instanceId?: string | null;
  stageLabel?: string;
  financialSettlement?: WorkflowFinancialSettlementSummary | null;
  style?: StyleProp<ViewStyle>;
}

/**
 * Compact pressable pill for queue rows, review headers, and cards across all
 * dynamic approval flows. Opens the read-only ApprovalFlowTrackerSheet on press.
 */
export function ApprovalStageBadgeButton({
  entityType,
  entityId,
  entityTitle,
  workflowState,
  instanceId,
  stageLabel: stageLabelOverride,
  financialSettlement = null,
  style,
}: ApprovalStageBadgeButtonProps) {
  const palette = useTheme();
  const [open, setOpen] = useState(false);

  const effectiveInstanceId = workflowState?.instanceId || instanceId;
  if (!effectiveInstanceId) return null;

  const total = workflowState?.totalSteps ?? 0;
  const current = workflowState?.currentStepIndex ?? null;
  const stageLabel =
    workflowState?.nodeLabel || stageLabelOverride || "Approval flow";
  const prefix = current && total > 1 ? `Stage ${current}/${total} · ` : "";
  const nextHint = workflowState?.nextNodeLabel
    ? `. Next: ${workflowState.nextNodeLabel}${
        workflowState.nextAssignees && workflowState.nextAssignees.length > 0
          ? ` (${workflowState.nextAssignees[0]})`
          : ""
      }`
    : "";

  const handlePress = (event: GestureResponderEvent) => {
    event?.stopPropagation?.();
    setOpen(true);
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${prefix}${stageLabel}. Tap to view all approval steps${nextHint}`}
        hitSlop={6}
        onPress={handlePress}
        style={({ pressed }) => [
          s.badge,
          {
            backgroundColor: pressed
              ? withOpacity(palette.primarySoft, 0.95)
              : palette.primarySoft,
            borderColor: withOpacity(palette.primary, pressed ? 0.55 : 0.3),
          },
          style,
        ]}
      >
        <GitBranch size={12} color={palette.primary} />
        <Text style={[s.label, { color: palette.primary }]}>
          {prefix}
          {stageLabel}
        </Text>
        <ChevronRight
          size={12}
          color={withOpacity(palette.primary, 0.78)}
        />
      </Pressable>

      <ApprovalFlowTrackerSheet
        open={open}
        onClose={() => setOpen(false)}
        entityType={entityType}
        entityId={entityId}
        entityTitle={entityTitle}
        financialSettlement={financialSettlement}
      />
    </>
  );
}

const s = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    minHeight: 32,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderWidth: 1,
    borderRadius: radius.control,
    maxWidth: "100%",
  },
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    flexShrink: 1,
  },
});
