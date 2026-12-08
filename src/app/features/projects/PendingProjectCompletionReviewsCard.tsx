import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import Calendar from "lucide-react-native/icons/calendar";
import ClipboardCheck from "lucide-react-native/icons/clipboard-check";
import Clock3 from "lucide-react-native/icons/clock-3";
import ExternalLink from "lucide-react-native/icons/external-link";
import Users from "lucide-react-native/icons/users";
import {
  Button,
  Card,
  Row,
  withOpacity,
} from "../../components/ui";
import { useAppearance, useTheme } from "../../components/ui/Appearance";
import { Text } from "../../components/ui/Typography";
import type { Navigate } from "../../shared/routes";
import { useAuth } from "../authentication";
import { isAdminRole } from "../../../core/web/app/shared/roles";
import {
  formatManilaDate,
  formatManilaDateTime,
} from "../../../core/web/app/shared/calendarDisplay";
import type {
  PendingProjectCompletionReview,
} from "../../../core/web/app/features/projects/services/projectLifecycleService";
import type { Project } from "../../../core/web/app/features/projects/services/types";
import {
  ApprovalStageBadgeButton,
  useWorkflowStates,
} from "../workflows";
import { ProjectCloseoutSheet } from "./ProjectCloseoutSheet";

export interface PendingProjectCompletionReviewsCardProps {
  items: PendingProjectCompletionReview[];
  focusProjectId?: string;
  navigate: Navigate;
  onChanged: () => Promise<unknown> | void;
}

/**
 * Native Project Completion Review Queue for Office Heads in Reviews.
 * Mirrors Web's ProjectCompletionReviewQueue with batch `project_closeout`
 * workflow badges, handover notes, Manila timestamps, and inline closeout review.
 */
export function PendingProjectCompletionReviewsCard({
  items,
  focusProjectId,
  navigate,
  onChanged,
}: PendingProjectCompletionReviewsCardProps) {
  const { profile } = useAuth();
  const palette = useTheme();
  const { isDark } = useAppearance();
  const [reviewing, setReviewing] =
    useState<PendingProjectCompletionReview | null>(null);

  const projectIds = useMemo(
    () => items.map((item) => item.projectId),
    [items],
  );
  const workflowStates = useWorkflowStates(
    "project_closeout",
    projectIds,
    items.length > 0,
  );

  if (!items.length || isAdminRole(profile?.role)) return null;

  const insetSurface = isDark
    ? withOpacity(palette.background, 0.72)
    : "#f7f9fd";

  const reviewingProject: Project | null = reviewing
    ? {
        id: reviewing.projectId,
        orgId: reviewing.orgId,
        title: reviewing.projectTitle,
        description: "",
        projectLeadId: reviewing.projectLeadId || undefined,
        status: "active",
        priority: "medium",
        startDate: reviewing.startDate || undefined,
        targetDate: reviewing.targetDate || undefined,
        completionReviewStatus: "requested",
        completionRequestedBy: reviewing.requestedBy || undefined,
        completionRequestedAt: reviewing.requestedAt || undefined,
        completionRequestNote: reviewing.note || undefined,
        createdAt: 0,
        updatedAt: 0,
      }
    : null;

  return (
    <>
      <Card
        title="Project completion reviews"
        icon={<ClipboardCheck size={16} color={palette.primary} />}
        badge={String(items.length)}
        badgeTone="warning"
        style={{ gap: 10 }}
      >
        <Text style={[styles.subtitle, { color: palette.mutedLabel }]}>
          Submitted by Project Leads for your final review before marking
          complete and archiving.
        </Text>

        {items.map((item) => {
          const wf = workflowStates.states[item.projectId];
          const isFocused = Boolean(
            focusProjectId && focusProjectId === item.projectId,
          );
          const showQuorum = Boolean(
            wf?.instanceId &&
              wf.approvalPolicy === "all_in_scope" &&
              wf.approvalsRequired > 1,
          );
          const dueLabel = wf?.dueAt
            ? formatManilaDateTime(wf.dueAt, "")
            : "";

          return (
            <View
              key={item.projectId}
              style={[
                styles.itemCard,
                {
                  backgroundColor: isFocused
                    ? withOpacity(palette.primary, 0.08)
                    : insetSurface,
                  borderColor: isFocused ? palette.primary : palette.border,
                },
              ]}
            >
              <View style={styles.titleRow}>
                <Text style={[styles.itemTitle, { color: palette.text }]}>
                  {item.projectTitle}
                </Text>
                {wf?.instanceId ? (
                  <ApprovalStageBadgeButton
                    entityType="project_closeout"
                    entityId={item.projectId}
                    entityTitle={item.projectTitle}
                    workflowState={wf}
                  />
                ) : (
                  <View
                    style={[
                      styles.fallbackBadge,
                      {
                        backgroundColor: palette.warningSoft,
                        borderColor: withOpacity(palette.warning, 0.28),
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.fallbackBadgeText,
                        { color: palette.warning },
                      ]}
                    >
                      Awaiting Head completion review
                    </Text>
                  </View>
                )}
              </View>

              <Text style={[styles.metaLine, { color: palette.mutedLabel }]}>
                Project Lead: {item.projectLeadName || "Assigned Lead"}
                {item.requestedAt
                  ? ` · Submitted ${formatManilaDateTime(item.requestedAt)}`
                  : ""}
              </Text>

              {(item.startDate || item.targetDate || showQuorum || dueLabel) && (
                <View style={styles.pillsRow}>
                  {item.startDate && item.targetDate && (
                    <View
                      style={[
                        styles.pill,
                        {
                          backgroundColor: palette.surface,
                          borderColor: palette.border,
                        },
                      ]}
                    >
                      <Calendar size={12} color={palette.mutedLabel} />
                      <Text
                        style={[styles.pillText, { color: palette.mutedLabel }]}
                      >
                        {formatManilaDate(item.startDate)} →{" "}
                        {formatManilaDate(item.targetDate)}
                      </Text>
                    </View>
                  )}
                  {showQuorum && wf && (
                    <View
                      style={[
                        styles.pill,
                        {
                          backgroundColor: palette.surface,
                          borderColor: palette.border,
                        },
                      ]}
                    >
                      <Users size={12} color={palette.mutedLabel} />
                      <Text
                        style={[styles.pillText, { color: palette.mutedLabel }]}
                      >
                        {wf.approvalsRecorded}/{wf.approvalsRequired} approved
                      </Text>
                    </View>
                  )}
                  {!!dueLabel && (
                    <View
                      style={[
                        styles.pill,
                        {
                          backgroundColor: palette.surface,
                          borderColor: palette.border,
                        },
                      ]}
                    >
                      <Clock3 size={12} color={palette.mutedLabel} />
                      <Text
                        style={[styles.pillText, { color: palette.mutedLabel }]}
                      >
                        Due {dueLabel}
                      </Text>
                    </View>
                  )}
                </View>
              )}

              {!!item.note && (
                <Text style={[styles.noteText, { color: palette.text }]}>
                  Handover note: {item.note}
                </Text>
              )}

              <Row>
                <Button
                  variant="outline"
                  accessibilityLabel={`Open project ${item.projectTitle}`}
                  icon={<ExternalLink size={15} color={palette.primary} />}
                  onPress={() =>
                    navigate({
                      name: "project",
                      id: item.projectId,
                      title: item.projectTitle,
                    })
                  }
                >
                  Open project
                </Button>
                <Button
                  accessibilityLabel={`Review and complete ${item.projectTitle}`}
                  icon={<ClipboardCheck size={15} color={palette.onPrimary} />}
                  onPress={() => setReviewing(item)}
                >
                  Review & complete
                </Button>
              </Row>
            </View>
          );
        })}
      </Card>

      {reviewing && reviewingProject && profile?.id && (
        <ProjectCloseoutSheet
          key={`reviews-closeout:${reviewing.projectId}`}
          project={reviewingProject}
          actor={profile.id}
          actorRole="head"
          mode="complete"
          navigate={navigate}
          onOpenFunding={() => {
            const target = reviewing;
            setReviewing(null);
            navigate({
              name: "project",
              id: target.projectId,
              view: "funding",
              title: target.projectTitle,
            });
          }}
          onClose={() => setReviewing(null)}
          onSaved={async () => {
            await workflowStates.refresh();
            await onChanged();
          }}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  subtitle: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  itemCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  titleRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  itemTitle: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: "700",
    flexShrink: 1,
  },
  fallbackBadge: {
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  fallbackBadgeText: {
    fontSize: 11,
    fontWeight: "700",
  },
  metaLine: {
    fontSize: 12,
    lineHeight: 17,
  },
  pillsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  pillText: {
    fontSize: 11.5,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  noteText: {
    fontSize: 12.5,
    lineHeight: 18,
  },
});
