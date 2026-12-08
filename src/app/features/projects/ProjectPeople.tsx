import { useMemo, useState } from "react";
import { officeLabel as mobileOfficeLabel } from "../../shared/officeLabels";
import { StyleSheet, View } from "react-native";
import {
  Empty,
  ErrorState,
  Loading,
  SearchField,
  Sheet,
  Status,
  withOpacity,
} from "../../components/ui";
import { Text } from "../../components/ui/Typography";
import { useAppearance, useTheme } from "../../components/ui/Appearance";
import { AvatarBadge } from "../tasks/TaskBentoComponents";
import { useFacts } from "../../shared/useFacts";
import { useAuth } from "../authentication";
import { supabase } from "../../../platform/supabase";
import {
  buildRoleCatalog,
  resolveAccountRoleDisplay,
} from "../../../core/web/app/features/permissions/hooks/useRoleCatalog";
import type { CustomRoleDefinition } from "../../../core/web/app/features/permissions/types";
import { fetchProjectOffices } from "../../../core/web/app/features/project-offices/services/projectOfficeService";
import { fetchMembers } from "../../../core/web/app/features/project-members/services/memberService";
import type { Project } from "../../../core/web/app/features/projects/services/types";

type MemberRoleMeta = {
  role: string;
  customRoleKey: string | null;
};

async function readMemberRoleLookup(userIds: readonly string[]): Promise<{
  byUserId: Map<string, MemberRoleMeta>;
  customRoles: CustomRoleDefinition[];
}> {
  const byUserId = new Map<string, MemberRoleMeta>();
  if (userIds.length === 0 || typeof supabase.from !== "function") {
    return { byUserId, customRoles: [] };
  }
  try {
    const profileQuery = supabase
      .from("profiles")
      .select("id,role,custom_role_key") as unknown as {
      in?: (
        col: string,
        values: readonly string[],
      ) => PromiseLike<{ data?: unknown; error?: unknown }>;
    };
    const customRoleQuery = supabase
      .from("custom_roles")
      .select("key,label,description,base_role") as unknown as PromiseLike<{
      data?: unknown;
      error?: unknown;
    }>;

    const [profilesRes, rolesRes] = await Promise.all([
      typeof profileQuery.in === "function"
        ? profileQuery.in("id", userIds)
        : Promise.resolve({ data: [], error: null }),
      Promise.resolve(customRoleQuery).catch(() => ({ data: [], error: null })),
    ]);

    if (!profilesRes.error && Array.isArray(profilesRes.data)) {
      for (const row of profilesRes.data as Array<Record<string, unknown>>) {
        if (typeof row?.id === "string" && typeof row?.role === "string") {
          byUserId.set(row.id, {
            role: row.role,
            customRoleKey:
              typeof row.custom_role_key === "string" &&
              row.custom_role_key.trim()
                ? row.custom_role_key.trim()
                : null,
          });
        }
      }
    }

    const customRoles: CustomRoleDefinition[] =
      !rolesRes.error && Array.isArray(rolesRes.data)
        ? (rolesRes.data as Array<Record<string, unknown>>)
            .filter(
              (row) =>
                typeof row?.key === "string" &&
                typeof row?.label === "string" &&
                typeof row?.base_role === "string",
            )
            .map((row) => ({
              key: String(row.key),
              label: String(row.label).trim(),
              description:
                typeof row.description === "string" ? row.description : "",
              baseRole: String(
                row.base_role,
              ) as CustomRoleDefinition["baseRole"],
            }))
        : [];

    return { byUserId, customRoles };
  } catch {
    return { byUserId, customRoles: [] };
  }
}

export function ProjectPeople({
  project,
  onClose,
}: {
  project: Project;
  onClose: () => void;
  onManage: () => void;
}) {
  const { profile } = useAuth();
  const palette = useTheme();
  const { isDark } = useAppearance();
  const [search, setSearch] = useState("");
  const facts = useFacts(
    `project-people:${profile?.id}:${project.id}`,
    async () => {
      const [snapshot, roster] = await Promise.all([
        fetchMembers(project.id),
        fetchProjectOffices(project.id),
      ]);
      const teams = new Set(
        roster.offices
          .filter(
            (office) =>
              office.invitation_status === "joined" &&
              ["lead", "collaborating"].includes(office.relationship_type),
          )
          .map((office) => office.id),
      );
      const editors = new Set(
        roster.members
          .filter(
            (member) => member.can_edit && teams.has(member.project_office_id),
          )
          .map((member) => `${member.project_office_id}:${member.user_id}`),
      );
      const userIds = Array.from(
        new Set(snapshot.members.map((member) => member.user_id).filter(Boolean)),
      );
      const { byUserId, customRoles } = await readMemberRoleLookup(userIds);
      const roleCatalog = buildRoleCatalog(customRoles);
      return { ...snapshot, editors, roleByUserId: byUserId, roleCatalog };
    },
  );
  const insetSurface = isDark
    ? withOpacity(palette.background, 0.72)
    : "#f7f9fd";

  const visibleMembers = useMemo(() => {
    const members = facts.data?.members ?? [];
    const query = search.trim().toLowerCase();
    if (!query) return members;
    return members.filter((member) => {
      const roleMeta = facts.data?.roleByUserId.get(member.user_id);
      const roleDisplay = roleMeta
        ? resolveAccountRoleDisplay(
            roleMeta.role,
            roleMeta.customRoleKey,
            facts.data?.roleCatalog ?? [],
          )
        : null;
      const haystack = [
        member.name,
        member.office_name,
        member.engagement,
        roleDisplay?.label,
        roleDisplay?.baseLabel,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [facts.data, search]);

  return (
    <Sheet open title="Project people" onClose={onClose}>
      {facts.error ? (
        <ErrorState error={facts.error} retry={() => void facts.refresh()} />
      ) : !facts.data ? (
        <Loading label="Loading project people" layout="people" />
      ) : facts.data.members.length ? (
        <View style={styles.list}>
          {facts.data.members.length > 3 && (
            <SearchField
              placeholder="Search people or roles"
              value={search}
              onChange={setSearch}
            />
          )}
          {visibleMembers.length === 0 ? (
            <Empty
              kind="workspace"
              compact
              title="No matching project people"
            />
          ) : (
            visibleMembers.map((member) => {
              const canEdit =
                member.eligible &&
                !member.access_ended_at &&
                facts.data?.editors.has(
                  `${member.project_office_id}:${member.user_id}`,
                );
              const roleMeta = facts.data?.roleByUserId.get(member.user_id);
              const roleDisplay = roleMeta
                ? resolveAccountRoleDisplay(
                    roleMeta.role,
                    roleMeta.customRoleKey,
                    facts.data?.roleCatalog ?? [],
                  )
                : null;
              return (
                <View
                  key={member.user_id + ":" + member.office}
                  style={[
                    styles.memberCard,
                    {
                      backgroundColor: insetSurface,
                      borderColor: palette.border,
                    },
                  ]}
                >
                  <AvatarBadge name={member.name || "Member"} size={36} />
                  <View style={styles.memberBody}>
                    <Text style={[styles.memberName, { color: palette.text }]}>
                      {member.name}
                    </Text>
                    <Text
                      style={[styles.memberSub, { color: palette.mutedLabel }]}
                    >
                      {mobileOfficeLabel(member.office_name || "Project member")}{" "}
                      · {member.engagement}
                    </Text>
                    <View style={styles.badgeRow}>
                      <Status value={member.state} variant="pill" />
                      {roleDisplay && (
                        <View
                          style={[
                            styles.roleBadge,
                            {
                              backgroundColor: roleDisplay.isCustom
                                ? palette.reviewSoft
                                : palette.surface,
                              borderColor: roleDisplay.isCustom
                                ? withOpacity(palette.review, 0.3)
                                : palette.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.roleBadgeText,
                              {
                                color: roleDisplay.isCustom
                                  ? palette.review
                                  : palette.muted,
                              },
                            ]}
                          >
                            {roleDisplay.label}
                          </Text>
                        </View>
                      )}
                      {roleDisplay?.isCustom && (
                        <View
                          style={[
                            styles.roleBadge,
                            {
                              backgroundColor: palette.surface,
                              borderColor: palette.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.roleBadgeText,
                              { color: palette.mutedLabel },
                            ]}
                          >
                            {roleDisplay.baseLabel}
                          </Text>
                        </View>
                      )}
                      {canEdit && (
                        <View
                          style={[
                            styles.editBadge,
                            {
                              backgroundColor: palette.primarySoft,
                              borderColor: withOpacity(palette.primary, 0.24),
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.editBadgeText,
                              { color: palette.primaryDark },
                            ]}
                          >
                            Can edit
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>
                </View>
              );
            })
          )}
        </View>
      ) : (
        <Empty kind="workspace" compact title="No project people to show" />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: 8,
  },
  memberCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  memberBody: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  memberName: {
    fontSize: 14.5,
    lineHeight: 19,
    fontWeight: "700",
  },
  memberSub: {
    fontSize: 12.5,
    lineHeight: 17,
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
  },
  roleBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  roleBadgeText: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "600",
  },
  editBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  editBadgeText: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "700",
  },
});
