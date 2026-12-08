import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, View } from "react-native";
import { getInactivityState } from "../../../core/web/app/features/session-security/services/sessionTimeline";
import { useAuth } from "./AuthProvider";
import { InactivityWarningSheet } from "./InactivityWarningSheet";
import { SessionDisplacedSheet } from "./SessionDisplacedSheet";

export interface NativeSessionGuardProps {
  children: ReactNode;
  /** Optional overrides for unit tests. */
  timeoutMs?: number;
  warningLeadMs?: number;
}

/**
 * Wraps the native app tree to:
 * 1. Track touch interaction & AppState resume against the configured `system_config`
 *    idle timeout (`InactivityWarningSheet` -> automatic sign-out).
 * 2. Present `SessionDisplacedSheet` whenever a displacement, force sign-out,
 *    unrecognized sign-in report, or inactivity timeout notice is active.
 */
export function NativeSessionGuard({
  children,
  timeoutMs,
  warningLeadMs,
}: NativeSessionGuardProps) {
  const {
    user,
    sessionPolicy,
    sessionNotice,
    clearSessionNotice,
    expireForInactivity,
    signOut,
  } = useAuth();

  const userId = user?.id || null;
  const effectiveTimeoutMs =
    timeoutMs ?? sessionPolicy.idleTimeoutMinutes * 60_000;
  const effectiveWarningLeadMs =
    warningLeadMs ?? sessionPolicy.warningLeadMinutes * 60_000;
  const effectiveTimeoutMinutes = Math.max(
    1,
    Math.round(effectiveTimeoutMs / 60_000),
  );

  const lastActivityRef = useRef(Date.now());
  const warningOpenRef = useRef(false);
  const logoutStartedRef = useRef(false);

  const [warningOpen, setWarningOpen] = useState(false);
  const [remainingMs, setRemainingMs] = useState(effectiveTimeoutMs);
  const [signingOut, setSigningOut] = useState(false);

  warningOpenRef.current = warningOpen;

  const recordActivity = useCallback(
    (force = false) => {
      if (!userId || logoutStartedRef.current) return;
      if (!force && warningOpenRef.current) return;
      lastActivityRef.current = Date.now();
      setWarningOpen(false);
      setRemainingMs(effectiveTimeoutMs);
    },
    [effectiveTimeoutMs, userId],
  );

  const triggerInactivityLogout = useCallback(async () => {
    if (logoutStartedRef.current || !userId) return;
    logoutStartedRef.current = true;
    setWarningOpen(false);
    await expireForInactivity(effectiveTimeoutMinutes);
  }, [effectiveTimeoutMinutes, expireForInactivity, userId]);

  const handleSignOutFromWarning = useCallback(async () => {
    if (logoutStartedRef.current) return;
    logoutStartedRef.current = true;
    setSigningOut(true);
    try {
      await signOut();
    } catch {
      logoutStartedRef.current = false;
      setSigningOut(false);
    }
  }, [signOut]);

  useEffect(() => {
    if (!userId) {
      logoutStartedRef.current = false;
      setWarningOpen(false);
      setSigningOut(false);
      return;
    }
    logoutStartedRef.current = false;
    setSigningOut(false);
    lastActivityRef.current = Date.now();
    setRemainingMs(effectiveTimeoutMs);

    const evaluate = () => {
      if (logoutStartedRef.current) return;
      const state = getInactivityState(
        lastActivityRef.current,
        Date.now(),
        effectiveTimeoutMs,
        effectiveWarningLeadMs,
      );
      setRemainingMs(state.remainingMs);
      setWarningOpen(state.phase === "warning");
      if (state.phase === "expired") {
        void triggerInactivityLogout();
      }
    };

    const ticker = setInterval(evaluate, 1000);
    const appSub = AppState.addEventListener("change", (next) => {
      if (next === "active") evaluate();
    });
    evaluate();

    return () => {
      clearInterval(ticker);
      appSub.remove();
    };
  }, [
    effectiveTimeoutMs,
    effectiveWarningLeadMs,
    triggerInactivityLogout,
    userId,
  ]);

  return (
    <View
      style={{ flex: 1 }}
      onTouchStart={() => recordActivity(false)}
    >
      {children}
      <InactivityWarningSheet
        open={Boolean(userId && warningOpen)}
        remainingMs={remainingMs}
        timeoutMinutes={effectiveTimeoutMinutes}
        signingOut={signingOut}
        onStaySignedIn={() => recordActivity(true)}
        onSignOut={() => void handleSignOutFromWarning()}
      />
      <SessionDisplacedSheet
        notice={sessionNotice}
        onDismiss={clearSessionNotice}
      />
    </View>
  );
}
