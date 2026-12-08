import type { AppRoute, PrimaryTab, RouteName } from "../../shared/routes";
import type { WorkspaceSnapshot } from "../../../core/web/app/features/workspaces/types";
import { isMobileRole } from "../../shared/mobileRoles";
import {
  accountingView,
  officeFinanceRoutes,
} from "../budget/mobileFinanceScope";
import {
  canOpenNativeSection,
  nativeImplementedSections,
} from "./nativeNavigation";

export const primaryTabs = (role: string): PrimaryTab[] =>
  !isMobileRole(role)
    ? []
    : role === "accounting_staff"
      ? ["home", "reviews", "work", "accounting", "inbox", "more"]
      : ["home", "reviews", "work", "projects", "inbox", "more"];
/** Tabs that keep a navigation stack but are reached from elsewhere, not the bar. */
export const hiddenBarTabs: readonly PrimaryTab[] = ["inbox"];
export const tabLabels: Record<PrimaryTab, string> = {
  home: "Home",
  reviews: "Reviews",
  work: "My Work",
  inbox: "Inbox",
  accounting: "Accounting",
  petty_cash: "Petty cash",
  projects: "Projects",
  more: "More",
};
export const tabRoots: Record<PrimaryTab, RouteName> = {
  home: "overview",
  reviews: "inbox",
  work: "personal_work",
  inbox: "inbox",
  accounting: "accounting_overview",
  petty_cash: "financial_reviews",
  projects: "projects",
  more: "profile",
};
export const defaultTab = (): PrimaryTab => "home";
/** Root route of a tab's stack (Reviews is Inbox decisions; Petty cash is Office petty cash). */
export const tabRootRoute = (tab: PrimaryTab): AppRoute =>
  tab === "reviews"
    ? { name: "inbox", view: "decisions", title: "Reviews" }
    : tab === "petty_cash"
      ? {
          name: "financial_reviews",
          recordType: "office_petty_cash",
          title: "Office petty cash",
        }
      : { name: tabRoots[tab] };
export const webOnly: Partial<Record<RouteName, string>> = {
  identity: "Head Office identity and access",
  intelligence: "Team intelligence",
  performance: "Performance reports",
  office_team: "Office Team on eFlow Web",
  accounting_journal: "Journal authoring",
  accounting_audit: "Financial audit explorer",
  users: "Account management",
  org_tree: "Organization administration",
  permissions: "Role defaults",
  audit: "System audit",
  administration: "System administration",
  migration: "Migration administration",
};
const admin = new Set<RouteName>([
  "users",
  "org_tree",
  "permissions",
  "audit",
  "administration",
  "migration",
]);
const deferred = new Set<RouteName>([
  "live",
  "help",
  "invitation",
  "activation",
]);
const knownRoutes = new Set([
  ...nativeImplementedSections,
  ...admin,
  ...deferred,
]);
const advancedProject = new Set([
  "analytics",
  "project_setup",
  "task_templates",
  "ai_draft",
  "gantt",
  "milestones",
  "sharing",
  "settings",
  "import",
  "funding_configuration",
  "people_management",
  "file_management",
]);
export type MobileDestination = {
  route: AppRoute;
  tab: PrimaryTab;
  disposition: "native" | "web" | "unavailable" | "denied";
  title: string;
  reason?: string;
};
export type ResolveMobileRouteOptions = {
  hasLeadingWork?: boolean;
  isCustomRole?: boolean;
};

export function resolveMobileRoute(
  input: AppRoute,
  role: string,
  can: (key: string) => boolean,
  origin?: PrimaryTab,
  options?: ResolveMobileRouteOptions,
): MobileDestination {
  const hasLeadingWork = Boolean(options?.hasLeadingWork);
  const isCustomRole = Boolean(options?.isCustomRole);
  const route = { ...input };
  if (route.name === "reviews") route.view = route.view || "decisions";
  if (route.name === "notifications" || route.name === "reviews")
    route.name = "inbox";
  if (route.name === "team") route.name = "office_team";
  if (route.name === "settings" && route.view === "profile") {
    route.name = "profile";
    delete route.view;
  }
  if (route.name === "tasks") route.name = "personal_work";
  if (route.name === "deadlines") {
    route.name = "personal_work";
    route.view = "deadlines";
  }
  if (route.name === "accounting_budgets" && !route.view)
    route.name = "accounting_overview";
  const isPettyCashRoute =
    route.name === "financial_reviews" &&
    (route.recordType === "office_petty_cash" ||
      (route.recordType === "office_petty_cash_staffing" && role === "head"));
  let tab: PrimaryTab =
    input.originTab ||
    origin ||
    (["project", "personal_project", "projects"].includes(route.name)
      ? role === "accounting_staff"
        ? "more"
        : "projects"
      : route.name === "task"
        ? "work"
        : route.name === "overview"
          ? "home"
          : [
                "personal_work",
                "subtasks",
                "history",
                "deadlines",
                "tasks",
              ].includes(route.name)
            ? "work"
            : route.name === "inbox" && route.view === "decisions"
              ? "reviews"
              : isPettyCashRoute
                ? "more"
                : route.name === "inbox" || route.name === "financial_reviews"
                  ? "inbox"
                  : route.name.startsWith("accounting_")
                    ? role === "accounting_staff"
                      ? "accounting"
                      : "more"
                    : "more");
  if (!primaryTabs(role).includes(tab))
    tab =
      (tab === "projects" || tab === "accounting" || tab === "petty_cash") &&
      role === "accounting_staff"
        ? "more"
        : defaultTab();
  const title =
    webOnly[route.name] ||
    route.title ||
    (
      {
        overview: "Home",
        personal_work: "My Work",
        projects: "Projects",
        project: "Project",
        personal_project: "Personal project",
        task: route.nodeId ? "Subtask details" : "Task details",
        inbox: "Inbox",
        office_team: "Office Team",
        accounting_overview: "Accounting",
        accounting_releases: "Requests & releases",
        profile: "Profile",
        settings: "Account & settings",
        messages: "Messages",
        announcements: "Announcements",
        financial_reviews: "Financial review",
        budget: "Office Budget",
        reports: "Office Analytics",
      } as Partial<Record<RouteName, string>>
    )[route.name] ||
    "Work details";
  const result = { route: { ...route, originTab: tab }, tab, title };
  if (!knownRoutes.has(route.name))
    return {
      ...result,
      disposition: "unavailable",
      reason:
        "This link is not supported in this mobile release. Open a destination from the tabs or More.",
    };
  if (!isMobileRole(role) || admin.has(route.name))
    return {
      ...result,
      disposition: "denied",
      reason:
        "This destination is available to authorized administrators in eFlow Web only.",
    };
  if (!canOpenNativeSection(role, route.name, can, hasLeadingWork))
    return {
      ...result,
      disposition: "denied",
      reason: "Your current account permissions do not allow this destination.",
    };
  const financeView = officeFinanceRoutes.includes(route.name)
    ? accountingView(
        route.view ??
          (route.name === "accounting_releases" ? "requests" : undefined),
      )
    : undefined;
  const canOpenRequestsView =
    (can("navigation.accounting_releases") &&
      (role === "accounting_staff" || isCustomRole)) ||
    (route.name === "budget" &&
      Boolean(route.recordId) &&
      can("navigation.department_budgets") &&
      (role === "head" || isCustomRole));
  const canOpenOverviewFinance =
    role === "accounting_staff" ||
    (role === "head" && route.name === "budget") ||
    (isCustomRole &&
      (can("navigation.accounting_overview") ||
        can("navigation.accounting_releases") ||
        (route.name === "budget" && can("navigation.department_budgets"))));
  if (
    (financeView === "requests" && !canOpenRequestsView) ||
    (financeView === "overview" && !canOpenOverviewFinance)
  )
    return {
      ...result,
      disposition: "denied",
      reason:
        "Open an authorized cash request from its work item or Inbox update.",
    };
  const webProjectSteps: Record<string, string> = {
    project_setup: route.name === "projects"
      ? "Choose Create project or open an existing planning project."
      : "Choose Continue project setup or Edit project details in Settings.",
    task_templates: "Open Edit project details, then Draft tasks to choose shared templates.",
    ai_draft: "Open Edit project details, then Draft tasks to generate tasks and subtasks with AI.",
    import: "Choose Import PDF in the project header.",
  };
  const canOpenReportsNatively =
    route.view !== "web" &&
    (role === "head" || (isCustomRole && can("navigation.reports")));
  if (
    webOnly[route.name] ||
    (route.name === "reports" && !canOpenReportsNatively) ||
    (route.name === "project" && !!route.id && advancedProject.has(route.view || "")) ||
    (route.name === "projects" && route.view === "project_setup" && role === "head") ||
    (route.name === "task" &&
      ["planning", "funding_configuration", "file_management"].includes(
        route.view || "",
      )) ||
    (route.name === "personal_project" &&
      ["planning", "access_management", "closeout", "file_management"].includes(
        route.view || "",
      )) ||
    (officeFinanceRoutes.includes(route.name) && !financeView)
  )
    return {
      ...result,
      disposition: "web",
      reason:
        (route.view && webProjectSteps[route.view]) ||
        "This workspace is managed in eFlow Web. Your permissions and original destination still apply.",
    };
  if (deferred.has(route.name))
    return {
      ...result,
      disposition: "unavailable",
      reason:
        route.name === "help" || route.name === "live"
          ? "AI Help and Live are not available in this mobile release."
          : "Open the original secure account link to continue.",
    };
  if (["project", "personal_project", "task"].includes(route.name) && !route.id)
    return {
      ...result,
      disposition: "unavailable",
      reason:
        "This link does not identify a work item. Open it from Projects or My Work.",
    };
  return { ...result, disposition: "native" };
}

/** An authorized workspace selection never imports the previous workspace's records. */
export function routeFitsWorkspace(
  route: AppRoute,
  snapshot?: WorkspaceSnapshot,
): boolean {
  if (!["project", "personal_project", "task"].includes(route.name))
    return true;
  if (!snapshot) return false;
  if (route.workspaceId && route.workspaceId !== snapshot.workspace.id)
    return false;
  if (route.workspaceKind && route.workspaceKind !== snapshot.workspace.kind)
    return false;
  if (
    route.name === "personal_project" &&
    snapshot.workspace.kind !== "personal" &&
    !snapshot.projects.some(
      (project) =>
        project.id === route.id &&
        project.kind === "personal" &&
        project.shortcut === true,
    )
  )
    return false;
  if (route.name === "task" && snapshot.workspace.kind !== "office")
    return false;
  const projectId = route.name === "task" ? route.projectId : route.id;
  return (
    !projectId ||
    snapshot.projects.some(
      (project) =>
        project.id === projectId &&
        (route.name === "project" || project.status !== "planning"),
    )
  );
}

export function bindWorkspace(
  route: AppRoute,
  snapshot?: WorkspaceSnapshot,
): AppRoute {
  return ["project", "personal_project", "task"].includes(route.name) &&
    snapshot &&
    routeFitsWorkspace(route, snapshot)
    ? {
        ...route,
        workspaceId: route.workspaceId || snapshot.workspace.id,
        workspaceKind: route.workspaceKind || snapshot.workspace.kind,
      }
    : route;
}

export function readMobileLocation(
  state: any,
): { tab: PrimaryTab; route?: AppRoute } | undefined {
  if (!state?.routes?.length) return;
  const active = state.routes[state.index ?? 0];
  if (!Object.prototype.hasOwnProperty.call(tabLabels, active.name)) return;
  let child = active;
  while (child.state?.routes?.length)
    child = child.state.routes[child.state.index ?? 0];
  return {
    tab: active.name,
    route:
      child.name === "Destination" && child.params?.name
        ? child.params
        : undefined,
  };
}
