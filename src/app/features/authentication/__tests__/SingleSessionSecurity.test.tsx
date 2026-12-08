import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Text } from "react-native";
import { ToastProvider } from "../../../components/ui/Toast";
import { AuthProvider, useAuth } from "../AuthProvider";
import { SessionDisplacedSheet } from "../SessionDisplacedSheet";
import { NativeSessionGuard } from "../NativeSessionGuard";
import {
  beginSelfReauth,
  claimMobileSession,
  endSelfReauth,
  fetchMobileSessionSecurityPolicy,
  getOrCreateMobileDeviceId,
  releaseMobileSession,
  resetNativeSessionSecurityForTest,
  sessionIdFromAccessToken,
  type SessionDisplacementNotice,
} from "../nativeSessionSecurity";
import { SettingsScreen } from "../../settings/SettingsScreen";

const mockSecureMap = new Map<string, string>();
const mockRpc = jest.fn<
  (name: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
>();
const mockSignOut = jest.fn(async () => ({ error: null }));
const mockGetSession = jest.fn(async () => ({
  data: {
    session: {
      access_token: makeJwt("sess-local-1"),
      user: { id: "user-1", email: "user@example.test" },
    },
  },
  error: null,
}));
let mockAuthCallback: ((event: string, session: unknown) => void) | undefined;
let mockSessionRegistryHandler:
  | ((payload: { new?: Record<string, unknown> }) => void)
  | undefined;
let mockSystemConfigRows: Array<{ key: string; value: string }> = [
  { key: "single_session_enforcement", value: "true" },
  { key: "session_idle_timeout_minutes", value: "30" },
  { key: "session_warning_lead_minutes", value: "5" },
  { key: "support_email", value: "it-admin@lgu.gov.ph" },
];

function encodeBase64Url(raw: string): string {
  const b64 = globalThis.btoa(raw);
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function makeJwt(sessionId: string): string {
  const header = encodeBase64Url(JSON.stringify({ alg: "HS256" }));
  const payload = encodeBase64Url(JSON.stringify({ session_id: sessionId }));
  return `${header}.${payload}.sig`;
}

jest.mock("../../../../platform/config", () => ({
  backendConfig: {
    url: "https://supabase.example.test",
    publicKey: "anon-key-1",
    mobileSignIn: true,
  },
  configurationError: "",
}));

jest.mock("../../../../platform/sessionStorage", () => ({
  sessionStorage: {
    getItem: async (key: string) => mockSecureMap.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      mockSecureMap.set(key, value);
    },
    removeItem: async (key: string) => {
      mockSecureMap.delete(key);
    },
  },
}));

jest.mock("../../../../platform/push", () => ({
  unregisterPushBeforeSignOut: async () => {},
}));

jest.mock("../../../../core/web/app/shared/authCacheReset", () => ({
  resetAuthCaches() {},
  registerAuthCacheReset() {
    return () => {};
  },
}));

jest.mock("../../../shared/postgresChannel", () => ({
  createPostgresChannel: () => ({
    on(
      _event: string,
      filter: { table?: string },
      callback: (payload: { new?: Record<string, unknown> }) => void,
    ) {
      if (filter?.table === "user_session_registry") {
        mockSessionRegistryHandler = callback;
      }
      return this;
    },
    subscribe() {
      return this;
    },
  }),
}));

jest.mock("../../../../platform/supabase", () => ({
  supabase: {
    rpc: (name: string, ...rest: unknown[]) =>
      rest.length > 0
        ? mockRpc(name, rest[0] as Record<string, unknown>)
        : mockRpc(name),
    auth: {
      onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
        mockAuthCallback = cb;
        return { data: { subscription: { unsubscribe() {} } } };
      },
      getSession: () => mockGetSession(),
      getUser: jest.fn(async () => ({
        data: { user: { id: "user-1", email: "user@example.test" } },
        error: null,
      })),
      signOut: () => mockSignOut(),
    },
    from: (table: string) => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      in: async () => ({
        data: table === "system_config" ? mockSystemConfigRows : [],
        error: null,
      }),
      single: async () => ({
        data: {
          id: "user-1",
          email: "user@example.test",
          full_name: "Ana Santos",
          role: "member",
          is_active: true,
          org_id: "office-1",
        },
        error: null,
      }),
      maybeSingle: async () => ({
        data: { id: "office-1", name: "Engineering Office" },
        error: null,
      }),
      then: (resolve: (val: unknown) => void) => resolve({ data: [], error: null }),
    }),
    removeChannel: jest.fn(),
  },
}));

beforeEach(async () => {
  jest.clearAllMocks();
  mockSecureMap.clear();
  resetNativeSessionSecurityForTest();
  await AsyncStorage.clear();
  mockSessionRegistryHandler = undefined;
  mockSystemConfigRows = [
    { key: "single_session_enforcement", value: "true" },
    { key: "session_idle_timeout_minutes", value: "30" },
    { key: "session_warning_lead_minutes", value: "5" },
    { key: "support_email", value: "it-admin@lgu.gov.ph" },
  ];
  mockRpc.mockImplementation(async (name) => {
    if (name === "eflow_claim_session") return { data: { status: "registered" }, error: null };
    if (name === "eflow_session_is_current") return { data: { current: true }, error: null };
    if (name === "eflow_release_session") return { data: null, error: null };
    if (name === "eflow_get_my_displacement") return { data: null, error: null };
    return { data: null, error: null };
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test("device ID persists stably across reads, claims mobile session, releases cleanly, and reads system_config policy", async () => {
  const firstId = await getOrCreateMobileDeviceId();
  resetNativeSessionSecurityForTest();
  const secondId = await getOrCreateMobileDeviceId();
  expect(firstId).toBe(secondId);
  expect(firstId.startsWith("mobile-")).toBe(true);

  const status = await claimMobileSession();
  expect(status).toBe("registered");
  expect(mockRpc).toHaveBeenCalledWith(
    "eflow_claim_session",
    expect.objectContaining({
      p_client_kind: "mobile",
      p_device_id: firstId,
      p_device_label: expect.stringMatching(/^Mobile · /),
    }),
  );

  await releaseMobileSession();
  expect(mockRpc).toHaveBeenCalledWith("eflow_release_session");

  expect(sessionIdFromAccessToken(makeJwt("sess-xyz-9"))).toBe("sess-xyz-9");

  const policy = await fetchMobileSessionSecurityPolicy();
  expect(policy).toEqual({
    singleSessionEnabled: true,
    idleTimeoutMinutes: 30,
    warningLeadMinutes: 5,
    supportEmail: "it-admin@lgu.gov.ph",
  });
});

test("SessionDisplacedSheet displays displacing device, Manila time, and posts 1-tap unrecognized sign-in report", async () => {
  const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue({
    ok: true,
    json: async () => ({ status: "reported" }),
  } as Response);
  const onDismiss = jest.fn();
  const notice: SessionDisplacementNotice = {
    reason: "signed_in_elsewhere",
    incidentId: "11111111-2222-4333-8444-555555555555",
    reportToken: "a".repeat(64),
    newDevice: "Web · Windows · Chrome",
    displacedDevice: "Mobile · Android 14",
    occurredAt: Date.parse("2026-12-08T02:15:00Z"),
  };

  await render(
    <ToastProvider>
      <SessionDisplacedSheet notice={notice} onDismiss={onDismiss} />
    </ToastProvider>,
  );

  expect(screen.getByText("Signed in on another device")).toBeOnTheScreen();
  expect(screen.getByText("Web · Windows · Chrome")).toBeOnTheScreen();
  expect(screen.getByText("Mobile · Android 14")).toBeOnTheScreen();
  expect(screen.getByText("12/08/2026, 10:15 AM")).toBeOnTheScreen();

  await fireEvent.press(
    screen.getByRole("button", { name: "Not you? Report unrecognized sign-in" }),
  );
  expect(screen.getByText("0 / 300")).toBeOnTheScreen();
  await fireEvent.changeText(
    screen.getByLabelText("Optional details for Admin"),
    "I was in a meeting and did not open Chrome.",
  );
  expect(screen.getByText("43 / 300")).toBeOnTheScreen();

  await fireEvent.press(
    screen.getByRole("button", { name: "Report & sign out all devices" }),
  );

  await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
  expect(fetchSpy).toHaveBeenCalledWith(
    "https://supabase.example.test/functions/v1/report-unrecognized-signin",
    expect.objectContaining({
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: "anon-key-1",
      },
      body: JSON.stringify({
        action: "report",
        incident_id: notice.incidentId,
        token: notice.reportToken,
        note: "I was in a meeting and did not open Chrome.",
      }),
    }),
  );
  expect(await screen.findByText("All sessions signed out")).toBeOnTheScreen();
  expect(
    screen.getByRole("button", { name: "Back to sign in" }),
  ).toBeOnTheScreen();
});

test("SessionDisplacedSheet confirms self sign-in via That was me and dismisses", async () => {
  const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue({
    ok: true,
    json: async () => ({ status: "confirmed" }),
  } as Response);
  const onDismiss = jest.fn();
  const notice: SessionDisplacementNotice = {
    reason: "signed_in_elsewhere",
    incidentId: "11111111-2222-4333-8444-555555555555",
    reportToken: "b".repeat(64),
    newDevice: "Web · macOS · Safari",
    occurredAt: Date.parse("2026-12-08T02:30:00Z"),
  };

  await render(
    <ToastProvider>
      <SessionDisplacedSheet notice={notice} onDismiss={onDismiss} />
    </ToastProvider>,
  );

  await fireEvent.press(
    screen.getByRole("button", { name: "That was me — back to sign in" }),
  );
  expect(onDismiss).toHaveBeenCalledTimes(1);
  await waitFor(() =>
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://supabase.example.test/functions/v1/report-unrecognized-signin",
      expect.objectContaining({
        body: JSON.stringify({
          action: "confirm",
          incident_id: notice.incidentId,
          token: notice.reportToken,
        }),
      }),
    ),
  );
});

test("AuthProvider displaces cleanly on realtime user_session_registry update without releasing the other device's slot", async () => {
  mockRpc.mockImplementation(async (name) => {
    if (name === "eflow_claim_session") return { data: { status: "current" }, error: null };
    if (name === "eflow_session_is_current") return { data: { current: true }, error: null };
    if (name === "eflow_get_my_displacement") {
      return {
        data: {
          reason: "signed_in_elsewhere",
          incident_id: "11111111-2222-4333-8444-555555555555",
          new_device: "Web · Windows · Edge",
          displaced_device: "Mobile · Android",
          occurred_at: "2026-12-08T03:00:00Z",
          report_token: "c".repeat(64),
        },
        error: null,
      };
    }
    return { data: null, error: null };
  });

  const view = await renderHook(() => useAuth(), { wrapper: AuthProvider });
  await waitFor(() => expect(view.result.current.profile?.id).toBe("user-1"));
  expect(mockSessionRegistryHandler).toBeDefined();

  // While self-reauth (password change) is in flight, displacement events are ignored.
  beginSelfReauth();
  mockRpc.mockImplementation(async (name) => {
    if (name === "eflow_session_is_current") return { data: { current: false }, error: null };
    return { data: null, error: null };
  });
  await act(async () => {
    mockSessionRegistryHandler?.({ new: { session_id: "sess-temp" } });
  });
  expect(mockSignOut).not.toHaveBeenCalled();
  endSelfReauth();

  // Real displacement from Web: server says is_current=false -> local signOut with skipServerRelease
  mockRpc.mockImplementation(async (name) => {
    if (name === "eflow_session_is_current") return { data: { current: false }, error: null };
    if (name === "eflow_get_my_displacement") {
      return {
        data: {
          reason: "signed_in_elsewhere",
          incident_id: "11111111-2222-4333-8444-555555555555",
          new_device: "Web · Windows · Edge",
          displaced_device: "Mobile · Android",
          occurred_at: "2026-12-08T03:00:00Z",
          report_token: "c".repeat(64),
        },
        error: null,
      };
    }
    return { data: null, error: null };
  });

  await act(async () => {
    mockSessionRegistryHandler?.({ new: { session_id: "sess-web-2" } });
  });

  await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1));
  expect(view.result.current.sessionNotice).toMatchObject({
    reason: "signed_in_elsewhere",
    newDevice: "Web · Windows · Edge",
  });
  expect(mockRpc).not.toHaveBeenCalledWith("eflow_release_session");
  expect(mockSignOut).toHaveBeenCalledTimes(1);
});

test("NativeSessionGuard displays inactivity warning countdown and signs out cleanly on expiry", async () => {
  jest.useFakeTimers();
  mockSignOut.mockImplementation(async () => {
    mockAuthCallback?.("SIGNED_OUT", null);
    return { error: null };
  });

  await render(
    <ToastProvider>
      <AuthProvider>
        <NativeSessionGuard timeoutMs={60_000} warningLeadMs={15_000}>
          <Text>Active workspace</Text>
        </NativeSessionGuard>
      </AuthProvider>
    </ToastProvider>,
  );

  await waitFor(() =>
    expect(screen.getByText("Active workspace")).toBeOnTheScreen(),
  );

  // Advance into the 15s warning window (46s idle -> 14s left)
  await act(async () => {
    jest.advanceTimersByTime(46_000);
  });
  expect(
    await screen.findByText("Your session is about to expire"),
  ).toBeOnTheScreen();

  // Tapping Stay signed in resets the inactivity clock
  await fireEvent.press(screen.getByRole("button", { name: "Stay signed in" }));
  expect(screen.queryByText("Your session is about to expire")).toBeNull();

  // Advance past the full 60s timeout -> signs out and shows inactivity notice sheet
  await act(async () => {
    jest.advanceTimersByTime(61_000);
  });
  expect(
    await screen.findByText("Signed out due to inactivity"),
  ).toBeOnTheScreen();
  expect(mockRpc).toHaveBeenCalledWith("eflow_release_session");
});

test("SettingsScreen Security tab displays Session protection policy and active device label", async () => {
  await render(
    <ToastProvider>
      <AuthProvider>
        <SettingsScreen initialView="security" navigate={jest.fn()} />
      </AuthProvider>
    </ToastProvider>,
  );

  expect(await screen.findByText("Session protection")).toBeOnTheScreen();
  expect(screen.getByText("1 active device")).toBeOnTheScreen();
  expect(
    screen.getByText("Protected · signs out other devices"),
  ).toBeOnTheScreen();
  expect(await screen.findByText("30 minutes")).toBeOnTheScreen();
  expect(screen.getByText(/^Mobile · /)).toBeOnTheScreen();
});
