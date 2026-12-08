import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { backendConfig } from "../../../platform/config";
import { sessionStorage } from "../../../platform/sessionStorage";
import { supabase } from "../../../platform/supabase";
import {
  DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES,
  DEFAULT_SESSION_WARNING_LEAD_MINUTES,
  getSessionSecurityPolicy,
  setRuntimeSystemSettings,
} from "../../../core/web/app/shared/systemRuntimeConfig";

export type SessionDisplacementReason =
  | "signed_in_elsewhere"
  | "reported_unrecognized"
  | "admin_force_signout"
  | "inactivity";

export interface SessionDisplacementNotice {
  reason: SessionDisplacementReason;
  incidentId?: string;
  status?: string;
  newDevice?: string | null;
  displacedDevice?: string | null;
  occurredAt: number;
  reportToken?: string | null;
  timeoutMinutes?: number;
  supportEmail?: string;
}

export type ClaimSessionStatus =
  | "registered"
  | "current"
  | "stale"
  | "displaced"
  | "replaced_silent"
  | "disabled"
  | "no_session"
  | "invalid";

export interface MobileSessionSecurityPolicy {
  singleSessionEnabled: boolean;
  idleTimeoutMinutes: number;
  warningLeadMinutes: number;
  supportEmail: string;
}

const DEVICE_ID_STORAGE_KEY = "device_id.v1";
const PENDING_NOTICE_KEY = "eflow.session-notice.v1";
const SYSTEM_CONFIG_KEYS = [
  "single_session_enforcement",
  "session_idle_timeout_minutes",
  "session_warning_lead_minutes",
  "support_email",
] as const;

let cachedDeviceId: string | null = null;
let selfReauthDepth = 0;

/** Marks an intentional same-device re-auth (e.g. password verification) so realtime ignores it. */
export function beginSelfReauth(): void {
  selfReauthDepth += 1;
}

export function endSelfReauth(): void {
  selfReauthDepth = Math.max(0, selfReauthDepth - 1);
}

export function isSelfReauthInFlight(): boolean {
  return selfReauthDepth > 0;
}

function generateDeviceId(): string {
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
  return `mobile-${random}`;
}

/** Stable random ID stored in SecureStore so same-phone logins don't look like another device. */
export async function getOrCreateMobileDeviceId(): Promise<string> {
  if (cachedDeviceId) return cachedDeviceId;
  try {
    const existing = (await sessionStorage.getItem(DEVICE_ID_STORAGE_KEY))?.trim();
    if (existing && existing.length >= 16 && existing.length <= 120) {
      cachedDeviceId = existing;
      return existing;
    }
    const created = generateDeviceId();
    await sessionStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    cachedDeviceId = created;
    return created;
  } catch {
    cachedDeviceId = generateDeviceId();
    return cachedDeviceId;
  }
}

export function describeCurrentMobileDevice(): string {
  const osLabel =
    Platform.OS === "ios"
      ? "iOS"
      : Platform.OS === "android"
        ? "Android"
        : Platform.OS === "web"
          ? "Web"
          : String(Platform.OS || "Device");
  const version =
    typeof Platform.Version === "string" || typeof Platform.Version === "number"
      ? String(Platform.Version).trim()
      : "";
  const osPart = version ? `${osLabel} ${version}` : osLabel;
  return `Mobile · ${osPart}`.slice(0, 120);
}

const BASE64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function decodeBase64Pure(padded: string): string {
  const clean = padded.replace(/[^A-Za-z0-9+/=]/g, "");
  let out = "";
  for (let i = 0; i < clean.length; i += 4) {
    const c1 = BASE64_ALPHABET.indexOf(clean[i] ?? "");
    const c2 = BASE64_ALPHABET.indexOf(clean[i + 1] ?? "");
    const c3 = clean[i + 2] === "=" ? -1 : BASE64_ALPHABET.indexOf(clean[i + 2] ?? "");
    const c4 = clean[i + 3] === "=" ? -1 : BASE64_ALPHABET.indexOf(clean[i + 3] ?? "");
    if (c1 < 0 || c2 < 0) break;
    const triple = (c1 << 18) | (c2 << 12) | ((c3 < 0 ? 0 : c3) << 6) | (c4 < 0 ? 0 : c4);
    out += String.fromCharCode((triple >> 16) & 0xff);
    if (c3 >= 0) out += String.fromCharCode((triple >> 8) & 0xff);
    if (c4 >= 0) out += String.fromCharCode(triple & 0xff);
  }
  return out;
}

function decodeBase64Url(input: string): string | null {
  try {
    const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    if (typeof globalThis.atob === "function") {
      return globalThis.atob(padded);
    }
    return decodeBase64Pure(padded);
  } catch {
    return null;
  }
}

/** Extracts `session_id` from a Supabase JWT access token (stable across refreshes). */
export function sessionIdFromAccessToken(
  token: string | null | undefined,
): string | null {
  if (!token) return null;
  const part = token.split(".")[1];
  if (!part) return null;
  const decoded = decodeBase64Url(part);
  if (!decoded) return null;
  try {
    const sid = (JSON.parse(decoded) as { session_id?: unknown })?.session_id;
    return typeof sid === "string" && sid.trim() ? sid.trim() : null;
  } catch {
    return null;
  }
}

export async function getCurrentMobileSessionId(): Promise<string | null> {
  if (typeof supabase.auth?.getSession !== "function") return null;
  try {
    const { data } = await supabase.auth.getSession();
    return sessionIdFromAccessToken(data.session?.access_token);
  } catch {
    return null;
  }
}

/** Registers this mobile session with eFlow's Single Active Session registry. */
export async function claimMobileSession(): Promise<ClaimSessionStatus | null> {
  if (typeof supabase.rpc !== "function") return null;
  try {
    const deviceId = await getOrCreateMobileDeviceId();
    const { data, error } = await supabase.rpc("eflow_claim_session", {
      p_client_kind: "mobile",
      p_device_label: describeCurrentMobileDevice(),
      p_device_id: deviceId,
    });
    if (error) return null;
    return ((data as { status?: ClaimSessionStatus } | null)?.status ??
      null) as ClaimSessionStatus | null;
  } catch {
    return null;
  }
}

/** Releases this device's active slot on intentional manual sign-out. */
export async function releaseMobileSession(): Promise<void> {
  if (typeof supabase.rpc !== "function") return;
  try {
    await supabase.rpc("eflow_release_session");
  } catch {
    // Non-blocking on sign-out.
  }
}

/** Returns whether this session is still the registered active session (null if unknown). */
export async function isCurrentMobileSession(): Promise<boolean | null> {
  if (typeof supabase.rpc !== "function") return null;
  try {
    const { data, error } = await supabase.rpc("eflow_session_is_current");
    if (error) return null;
    const current = (data as { current?: unknown } | null)?.current;
    return typeof current === "boolean" ? current : null;
  } catch {
    return null;
  }
}

/** Fetches server displacement metadata (device, timestamp, one-time report token). */
export async function fetchMyMobileDisplacement(): Promise<SessionDisplacementNotice | null> {
  if (typeof supabase.rpc !== "function") return null;
  try {
    const { data, error } = await supabase.rpc("eflow_get_my_displacement");
    if (error || !data || typeof data !== "object") return null;
    const row = data as Record<string, unknown>;
    const reason = row.reason;
    if (
      reason !== "signed_in_elsewhere" &&
      reason !== "reported_unrecognized" &&
      reason !== "admin_force_signout"
    ) {
      return null;
    }
    const parsedTime =
      typeof row.occurred_at === "string" ? Date.parse(row.occurred_at) : NaN;
    return {
      reason,
      incidentId: typeof row.incident_id === "string" ? row.incident_id : undefined,
      status: typeof row.status === "string" ? row.status : undefined,
      newDevice: typeof row.new_device === "string" ? row.new_device : null,
      displacedDevice:
        typeof row.displaced_device === "string" ? row.displaced_device : null,
      occurredAt: Number.isFinite(parsedTime) ? parsedTime : Date.now(),
      reportToken: typeof row.report_token === "string" ? row.report_token : null,
    };
  } catch {
    return null;
  }
}

function resolveReportEndpoint(): { url: string; anonKey: string } {
  const baseUrl = String(backendConfig.url || "").trim().replace(/\/+$/, "");
  const anonKey = String(backendConfig.publicKey || "").trim();
  if (!baseUrl || !anonKey) {
    throw new Error("Reporting is unavailable. Contact your Admin.");
  }
  return {
    url: `${baseUrl}/functions/v1/report-unrecognized-signin`,
    anonKey,
  };
}

/**
 * Signed-out report from SessionDisplacedSheet authenticated by the one-time token.
 * Revokes both sessions and creates an Admin security incident in ReportedSignInsTab.
 */
export async function reportUnrecognizedMobileSignIn(input: {
  incidentId: string;
  token: string;
  note?: string;
}): Promise<void> {
  const { url, anonKey } = resolveReportEndpoint();
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: anonKey,
    },
    body: JSON.stringify({
      action: "report",
      incident_id: input.incidentId,
      token: input.token,
      note: input.note?.trim().slice(0, 300) ?? "",
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      detail?: string;
    };
    throw new Error(
      body.detail || "Reporting is unavailable. Contact your Admin.",
    );
  }
}

/** Signed-out "That was me" confirmation: marks incident confirmed and invalidates the token. */
export async function confirmUnrecognizedMobileSignIn(input: {
  incidentId: string;
  token: string;
}): Promise<void> {
  try {
    const { url, anonKey } = resolveReportEndpoint();
    await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: anonKey,
      },
      body: JSON.stringify({
        action: "confirm",
        incident_id: input.incidentId,
        token: input.token,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    // Non-blocking on dismiss.
  }
}

/** Reads runtime session security policy from `system_config` and updates shared runtime config. */
export async function fetchMobileSessionSecurityPolicy(): Promise<MobileSessionSecurityPolicy> {
  const fallbackPolicy = getSessionSecurityPolicy();
  const defaults: MobileSessionSecurityPolicy = {
    singleSessionEnabled: true,
    idleTimeoutMinutes:
      fallbackPolicy.idleTimeoutMinutes || DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES,
    warningLeadMinutes:
      fallbackPolicy.warningLeadMinutes || DEFAULT_SESSION_WARNING_LEAD_MINUTES,
    supportEmail: "",
  };
  if (typeof supabase.from !== "function") return defaults;
  try {
    const query = supabase.from("system_config").select("key,value") as unknown as {
      in?: (
        col: string,
        values: readonly string[],
      ) => PromiseLike<{ data?: unknown; error?: unknown }>;
    };
    if (typeof query.in !== "function") return defaults;
    const { data, error } = await query.in("key", SYSTEM_CONFIG_KEYS);
    if (error || !Array.isArray(data)) return defaults;

    const map = new Map<string, string>();
    for (const row of data as Array<{ key?: unknown; value?: unknown }>) {
      if (typeof row?.key === "string" && typeof row?.value === "string") {
        map.set(row.key, row.value);
      }
    }

    const singleSessionEnabled =
      (map.get("single_session_enforcement") ?? "true") !== "false";
    const parsedIdle = Number(map.get("session_idle_timeout_minutes"));
    const parsedWarn = Number(map.get("session_warning_lead_minutes"));
    const supportEmail = (map.get("support_email") ?? "").trim();

    setRuntimeSystemSettings({
      ...(Number.isInteger(parsedIdle)
        ? { sessionIdleTimeoutMinutes: parsedIdle }
        : {}),
      ...(Number.isInteger(parsedWarn)
        ? { sessionWarningLeadMinutes: parsedWarn }
        : {}),
      ...(supportEmail ? { supportEmail } : {}),
    });

    const synced = getSessionSecurityPolicy();
    return {
      singleSessionEnabled,
      idleTimeoutMinutes: synced.idleTimeoutMinutes,
      warningLeadMinutes: synced.warningLeadMinutes,
      supportEmail,
    };
  } catch {
    return defaults;
  }
}

export async function savePendingSessionNotice(
  notice: SessionDisplacementNotice,
): Promise<void> {
  try {
    await AsyncStorage.setItem(PENDING_NOTICE_KEY, JSON.stringify(notice));
  } catch {
    // Non-fatal in restricted storage environments.
  }
}

export async function readPendingSessionNotice(): Promise<SessionDisplacementNotice | null> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_NOTICE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SessionDisplacementNotice> | null;
    if (
      !parsed ||
      !["signed_in_elsewhere", "reported_unrecognized", "admin_force_signout", "inactivity"].includes(
        String(parsed.reason),
      )
    ) {
      return null;
    }
    return {
      reason: parsed.reason as SessionDisplacementReason,
      incidentId:
        typeof parsed.incidentId === "string" ? parsed.incidentId : undefined,
      status: typeof parsed.status === "string" ? parsed.status : undefined,
      newDevice: typeof parsed.newDevice === "string" ? parsed.newDevice : null,
      displacedDevice:
        typeof parsed.displacedDevice === "string"
          ? parsed.displacedDevice
          : null,
      occurredAt:
        typeof parsed.occurredAt === "number" && Number.isFinite(parsed.occurredAt)
          ? parsed.occurredAt
          : Date.now(),
      reportToken:
        typeof parsed.reportToken === "string" ? parsed.reportToken : null,
      timeoutMinutes:
        typeof parsed.timeoutMinutes === "number"
          ? parsed.timeoutMinutes
          : undefined,
      supportEmail:
        typeof parsed.supportEmail === "string"
          ? parsed.supportEmail
          : undefined,
    };
  } catch {
    return null;
  }
}

export async function clearPendingSessionNotice(): Promise<void> {
  try {
    await AsyncStorage.removeItem(PENDING_NOTICE_KEY);
  } catch {
    // Non-fatal.
  }
}

/** Test-only helper to reset cached device id and self-reauth depth. */
export function resetNativeSessionSecurityForTest(): void {
  cachedDeviceId = null;
  selfReauthDepth = 0;
}
