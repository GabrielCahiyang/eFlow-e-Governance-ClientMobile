import { createPostgresChannel } from "../../shared/postgresChannel";
import {
  clearDisplayCache,
  setDisplayCacheActor,
} from "../../shared/displayCache";
import {
  AccountActionContext,
  type AccountActionAccess,
} from "../../shared/AccountActionAccess";
import { readWithTimeout } from "../../shared/readTimeout";
import {
  feedback,
  isConnectionFailure,
  PublicMessageError,
} from "../../shared/userMessages";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState } from "react-native";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../../../platform/supabase";
import { unregisterPushBeforeSignOut } from "../../../platform/push";
import { resetAuthCaches } from "../../../core/web/app/shared/authCacheReset";
import { normalizeUserRole } from "../../../core/web/app/shared/roles";
import { isMobileRole } from "../../shared/mobileRoles";
import { resolvePermissions } from "../../../core/web/app/features/permissions/selectors";
import type { UserProfile, Organization } from "../../../core/web/app/types";
import type { CustomRoleDefinition } from "../../../core/web/app/features/permissions/types";
import { readAssignedCustomRole } from "./assignedCustomRole";
import {
  claimMobileSession,
  clearPendingSessionNotice,
  fetchMobileSessionSecurityPolicy,
  fetchMyMobileDisplacement,
  getCurrentMobileSessionId,
  isCurrentMobileSession,
  isSelfReauthInFlight,
  readPendingSessionNotice,
  releaseMobileSession,
  savePendingSessionNotice,
  type MobileSessionSecurityPolicy,
  type SessionDisplacementNotice,
} from "./nativeSessionSecurity";
import {
  DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES,
  DEFAULT_SESSION_WARNING_LEAD_MINUTES,
} from "../../../core/web/app/shared/systemRuntimeConfig";

export type SignOutOptions = {
  skipServerRelease?: boolean;
  preserveNotice?: boolean;
};

type AuthValue = {
  user: User | null;
  profile: UserProfile | null;
  organization: Organization | null;
  customRole: CustomRoleDefinition | null;
  loading: boolean;
  checkingAccess: boolean;
  accessError?: Error;
  error?: Error;
  permissions: Set<string>;
  sessionNotice: SessionDisplacementNotice | null;
  sessionPolicy: MobileSessionSecurityPolicy;
  clearSessionNotice: () => void;
  expireForInactivity: (timeoutMinutes: number) => Promise<void>;
  can: (key: string) => boolean;
  /** Last verified visibility for an already mounted destination; never action authority. */
  canDisplayDestination: (key: string) => boolean;
  refresh: () => Promise<void>;
  signOut: (options?: SignOutOptions) => Promise<void>;
};
const AuthContext = createContext<AuthValue | null>(null);
/** Realtime filter for the role-default rows that can change this actor's access. */
export function roleDefaultsFilter(role: string) {
  return "role=eq." + role;
}
function temporaryFailure(error: unknown) {
  const failure = error as { status?: number; name?: string } | null;
  if (failure?.status === 401 || failure?.status === 403) return false;
  return (
    isConnectionFailure(error) ||
    failure?.name === "TimeoutError" ||
    failure?.name === "AuthRetryableFetchError" ||
    (typeof failure?.status === "number" && failure.status >= 500)
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null),
    [profile, setProfile] = useState<UserProfile | null>(null),
    [organization, setOrganization] = useState<Organization | null>(null),
    [customRole, setCustomRole] = useState<CustomRoleDefinition | null>(null),
    [permissions, setPermissions] = useState(new Set<string>()),
    [loading, setLoading] = useState(true),
    [checkingAccess, setCheckingAccess] = useState(false),
    [accessError, setAccessError] = useState<Error>(),
    [error, setError] = useState<Error>(),
    [sessionNotice, setSessionNotice] =
      useState<SessionDisplacementNotice | null>(null),
    [sessionPolicy, setSessionPolicy] = useState<MobileSessionSecurityPolicy>({
      singleSessionEnabled: true,
      idleTimeoutMinutes: DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES,
      warningLeadMinutes: DEFAULT_SESSION_WARNING_LEAD_MINUTES,
      supportEmail: "",
    });
  const version = useRef(0),
    accessSignature = useRef(""),
    identity = useRef<string | null>(null),
    current = useRef<User | null>(null),
    verifiedProfile = useRef<UserProfile | null>(null),
    verifiedPermissions = useRef(new Set<string>()),
    displayPermissions = useRef(new Set<string>()),
    appState = useRef(AppState.currentState),
    needsResumeCheck = useRef(AppState.currentState === "background"),
    displacementInFlight = useRef(false),
    sessionPolicyRef = useRef(sessionPolicy),
    actionAccess = useRef<AccountActionAccess>({ actor: null, ready: false }),
    pending = useRef<{
      actor: string;
      promise: Promise<void>;
      again: boolean;
    } | null>(null);
  sessionPolicyRef.current = sessionPolicy;

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
    void clearPendingSessionNotice();
  }, []);

  const requestRefresh = useCallback((invalidate = false): Promise<void> => {
    const actor = current.current;
    if (!actor) return Promise.resolve();
    actionAccess.current = { actor: actor.id, ready: false };
    verifiedPermissions.current = new Set();
    setPermissions(new Set());
    if (pending.current?.actor === actor.id) {
      if (invalidate) {
        ++version.current;
        pending.current.again = true;
      }
      return pending.current.promise;
    }
    const job = { actor: actor.id, promise: Promise.resolve(), again: false };
    pending.current = job;
    job.promise = (async () => {
      do {
        job.again = false;
        const revision = ++version.current;
        const isCurrent = () =>
          revision === version.current && current.current?.id === actor.id;
        setLoading(!verifiedProfile.current);
        setCheckingAccess(true);
        setAccessError(undefined);
        setError(undefined);
        try {
          const access = await readWithTimeout(async () => {
            const verified = await supabase.auth.getUser();
            if (verified.error) throw verified.error;
            if (verified.data.user?.id !== actor.id)
              throw new Error("Your session changed. Sign in again.");
            const result = await supabase
              .from("profiles")
              .select("*")
              .eq("id", actor.id)
              .single();
            if (result.error) throw result.error;
            const role = normalizeUserRole(result.data.role);
            if (!isMobileRole(role))
              throw new PublicMessageError(feedback.invalidCredentials);
            if (!result.data.is_active)
              throw new Error(
                "This account is inactive. Contact your Office Head or Admin.",
              );
            const assignedRole = await readAssignedCustomRole(
              result.data.custom_role_key,
              role,
            );
            const [defaults, overrides, org] = await Promise.all([
              supabase
                .from("role_permissions")
                .select("*")
                .eq("role", assignedRole?.key || role),
              supabase
                .from("user_permission_overrides")
                .select("*")
                .eq("user_id", actor.id),
              result.data.org_id
                ? supabase
                    .from("organizations")
                    .select("*")
                    .eq("id", result.data.org_id)
                    .maybeSingle()
                : Promise.resolve({ data: null, error: null }),
            ]);
            if (defaults.error) throw defaults.error;
            if (overrides.error) throw overrides.error;
            if (org.error) throw org.error;
            const resolved = resolvePermissions(
              role,
              (defaults.data || []).map((r) => ({
                role: r.role,
                permission: r.permission,
                allowed: r.allowed,
              })),
              (overrides.data || []).map((r) => ({
                userId: r.user_id,
                permission: r.permission,
                allowed: r.allowed,
                setBy: r.set_by,
              })),
              assignedRole,
            );
            return {
              profile: {
                ...result.data,
                role,
                uid: result.data.id,
                fullName: result.data.full_name,
                departmentId: result.data.org_id,
                department: result.data.org_id,
              } as UserProfile,
              org: org.data as Organization | null,
              customRole: assignedRole,
              permissions: resolved,
            };
          });
          if (!isCurrent()) continue;
          const signature = JSON.stringify([
            actor.id,
            access.profile.role,
            access.profile.org_id,
            access.customRole,
            [...access.permissions].sort(),
          ]);
          setDisplayCacheActor(actor.id);
          if (accessSignature.current && accessSignature.current !== signature)
            clearDisplayCache("access");
          accessSignature.current = signature;
          verifiedProfile.current = access.profile;
          setProfile(access.profile);
          setOrganization(access.org);
          setCustomRole(access.customRole);
          setPermissions(access.permissions);
          verifiedPermissions.current = access.permissions;
          displayPermissions.current = access.permissions;
          actionAccess.current = {
            actor: actor.id,
            ready: appState.current !== "background" && !job.again,
          };
        } catch (reason) {
          if (!isCurrent()) continue;
          const failure =
            reason instanceof Error
              ? reason
              : new Error("Could not verify your account access.");
          if (verifiedProfile.current && temporaryFailure(reason)) {
            // Last verified display context remains readable; it cannot authorize writes.
            setAccessError(failure);
          } else {
            verifiedProfile.current = null;
            setDisplayCacheActor(null);
            setProfile(null);
            setOrganization(null);
            setCustomRole(null);
            setPermissions(new Set());
            setError(failure);
          }
        }
      } while (
        job.again &&
        current.current?.id === actor.id &&
        appState.current !== "background"
      );
    })().finally(() => {
      if (pending.current === job) {
        pending.current = null;
        setCheckingAccess(false);
        setLoading(false);
      }
    });
    return job.promise;
  }, []);
  const refresh = useCallback(() => requestRefresh(), [requestRefresh]);

  useEffect(() => {
    let alive = true;
    const receive = (next: User | null) => {
      if (!alive) return;
      const nextId = next?.id || null;
      if (identity.current !== nextId) {
        ++version.current;
        pending.current = null;
        actionAccess.current = { actor: nextId, ready: false };
        verifiedProfile.current = null;
        accessSignature.current = "";
        resetAuthCaches();
        setDisplayCacheActor(nextId);
        setProfile(null);
        setOrganization(null);
        setCustomRole(null);
        setPermissions(new Set());
        setAccessError(undefined);
        setError(undefined);
        setCheckingAccess(false);
        setLoading(!!next);
        if (next) {
          setSessionNotice(null);
          void clearPendingSessionNotice();
        }
        identity.current = nextId;
      }
      current.current = next;
      setUser(next);
      if (!next) setLoading(false);
    };
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) =>
      receive(session?.user || null),
    );
    const initialVersion = version.current;
    void readPendingSessionNotice().then((stored) => {
      if (alive && stored) setSessionNotice(stored);
    });
    void supabase.auth.getSession().then(({ data, error }) => {
      if (!alive || initialVersion !== version.current) return;
      if (error) {
        setError(error);
        setLoading(false);
      } else receive(data.session?.user || null);
    });
    return () => {
      alive = false;
      ++version.current;
      pending.current = null;
      actionAccess.current.ready = false;
      subscription.unsubscribe();
    };
  }, []);
  const signOut = useCallback(async (options?: SignOutOptions) => {
    const actorProfile = verifiedProfile.current;
    const skipServerRelease = options?.skipServerRelease === true;
    const preserveNotice = options?.preserveNotice === true;
    current.current = null;
    actionAccess.current.ready = false;
    ++version.current;
    pending.current = null;
    verifiedProfile.current = null;
    setDisplayCacheActor(null);
    setProfile(null);
    setOrganization(null);
    setCustomRole(null);
    setPermissions(new Set());
    setError(undefined);
    setAccessError(undefined);
    setLoading(false);
    setCheckingAccess(false);
    if (!preserveNotice) {
      setSessionNotice(null);
      void clearPendingSessionNotice();
    }
    resetAuthCaches();
    if (!skipServerRelease) {
      await releaseMobileSession();
    }
    if (actorProfile) await unregisterPushBeforeSignOut(actorProfile.id);
    const result = await supabase.auth.signOut({ scope: "local" });
    if (result.error) throw result.error;
  }, []);

  const expireForInactivity = useCallback(
    async (timeoutMinutes: number) => {
      const notice: SessionDisplacementNotice = {
        reason: "inactivity",
        timeoutMinutes,
        occurredAt: Date.now(),
        supportEmail: sessionPolicyRef.current.supportEmail || undefined,
      };
      setSessionNotice(notice);
      await savePendingSessionNotice(notice);
      await signOut({ preserveNotice: true }).catch(() => {});
    },
    [signOut],
  );

  // Single active session watcher (registered before access channel so access
  // realtime hooks remain independent).
  useEffect(() => {
    if (!user?.id || typeof supabase.rpc !== "function") return;
    let alive = true;
    let subscribedOnce = false;
    displacementInFlight.current = false;

    const handleDisplaced = async () => {
      if (!alive || displacementInFlight.current || isSelfReauthInFlight()) {
        return;
      }
      displacementInFlight.current = true;
      const displacement = await fetchMyMobileDisplacement().catch(() => null);
      const notice: SessionDisplacementNotice = displacement
        ? {
            ...displacement,
            supportEmail: sessionPolicyRef.current.supportEmail || undefined,
          }
        : {
            reason: "signed_in_elsewhere",
            occurredAt: Date.now(),
            supportEmail: sessionPolicyRef.current.supportEmail || undefined,
          };
      if (alive) setSessionNotice(notice);
      await savePendingSessionNotice(notice);
      await signOut({ skipServerRelease: true, preserveNotice: true }).catch(
        () => {},
      );
    };

    const verifySession = async (delayMs = 0) => {
      if (!alive || displacementInFlight.current || isSelfReauthInFlight()) {
        return;
      }
      if (delayMs > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
      }
      if (!alive || displacementInFlight.current || isSelfReauthInFlight()) {
        return;
      }
      const isCurrent = await isCurrentMobileSession();
      if (
        isCurrent === false &&
        alive &&
        !displacementInFlight.current &&
        !isSelfReauthInFlight()
      ) {
        await handleDisplaced();
      }
    };

    void fetchMobileSessionSecurityPolicy().then((policy) => {
      if (alive) setSessionPolicy(policy);
    });

    // Claim or verify on mount so stale sessions resumed from storage displace immediately.
    void claimMobileSession().then((status) => {
      if (!alive || displacementInFlight.current || isSelfReauthInFlight()) {
        return;
      }
      if (status === "stale") {
        void handleDisplaced();
      } else {
        void verifySession();
      }
    });

    const channel = createPostgresChannel("native-session-registry-" + user.id)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "user_session_registry",
          filter: "user_id=eq." + user.id,
        },
        (payload) => {
          if (!alive || displacementInFlight.current || isSelfReauthInFlight()) {
            return;
          }
          const nextRow = (payload?.new ?? null) as {
            session_id?: string | null;
            revoke_reason?: string | null;
          } | null;
          if (!nextRow) return;
          void getCurrentMobileSessionId().then((localSid) => {
            if (
              !alive ||
              displacementInFlight.current ||
              isSelfReauthInFlight()
            ) {
              return;
            }
            const incomingSid = nextRow.session_id ?? null;
            if (incomingSid === null && nextRow.revoke_reason) {
              void verifySession(0);
              return;
            }
            if (incomingSid && (!localSid || incomingSid !== localSid)) {
              void verifySession(250);
            }
          });
        },
      )
      .subscribe((status) => {
        if (!alive || status !== "SUBSCRIBED") return;
        if (subscribedOnce) void verifySession(0);
        subscribedOnce = true;
      });

    const appSub = AppState.addEventListener("change", (next) => {
      if (next === "active") void verifySession(0);
    });

    return () => {
      alive = false;
      appSub.remove();
      void supabase.removeChannel(channel);
    };
  }, [user?.id, signOut]);

  useEffect(() => {
    if (!user) return;
    void refresh();
    const accessChanged = () => {
      actionAccess.current.ready = false;
      clearDisplayCache("access");
      void requestRefresh(true);
    };
    let subscribed = false;
    const channel = createPostgresChannel("native-access-" + user.id)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "profiles",
          filter: "id=eq." + user.id,
        },
        accessChanged,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "user_permission_overrides",
          filter: "user_id=eq." + user.id,
        },
        accessChanged,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "project_office_members",
          filter: "user_id=eq." + user.id,
        },
        accessChanged,
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          if (subscribed) void requestRefresh(true);
          subscribed = true;
        }
      });
    const fallback = setInterval(() => {
      // Reconcile missed events (including filtered DELETE events) for every actor.
      if (appState.current === "active") void requestRefresh(true);
    }, 60_000);
    const app = AppState.addEventListener("change", (state) => {
      appState.current = state;
      if (state === "background") {
        needsResumeCheck.current = true;
        ++version.current;
        actionAccess.current.ready = false;
      }
      if (state === "active" && needsResumeCheck.current) {
        needsResumeCheck.current = false;
        void requestRefresh(true);
      }
    });
    return () => {
      clearInterval(fallback);
      app.remove();
      void supabase.removeChannel(channel);
    };
  }, [user?.id, refresh, requestRefresh]);
  // Assignment changes arrive through profiles, including changes within the same base role.
  const role = profile?.role;
  const customRoleKey = profile?.custom_role_key?.trim() || null;
  useEffect(() => {
    if (!user || !role) return;
    let subscribed = false;
    const accessChanged = () => {
      actionAccess.current.ready = false;
      clearDisplayCache("access");
      void requestRefresh(true);
    };
    const channel = createPostgresChannel("native-role-access-" + user.id).on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "role_permissions",
        filter: roleDefaultsFilter(customRoleKey || role),
      },
      accessChanged,
    );
    if (customRoleKey) {
      channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "custom_roles",
          filter: "key=eq." + customRoleKey,
        },
        accessChanged,
      );
    }
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        if (subscribed) void requestRefresh(true);
        subscribed = true;
      }
    });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id, role, customRoleKey, requestRefresh]);
  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        organization,
        customRole,
        permissions,
        loading,
        checkingAccess,
        accessError,
        error,
        sessionNotice,
        sessionPolicy,
        clearSessionNotice,
        expireForInactivity,
        refresh,
        signOut,
        can: (key) =>
          actionAccess.current.ready &&
          current.current?.id === profile?.id &&
          !!verifiedProfile.current?.is_active &&
          verifiedPermissions.current.has(key),
        canDisplayDestination: (key) =>
          current.current?.id === profile?.id &&
          !!verifiedProfile.current?.is_active &&
          displayPermissions.current.has(key),
      }}
    >
      <AccountActionContext.Provider value={actionAccess}>
        {children}
      </AccountActionContext.Provider>
    </AuthContext.Provider>
  );
}
export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("AuthProvider is missing");
  return value;
}
