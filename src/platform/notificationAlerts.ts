import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import type { AudioPlayer } from "expo-audio";
import type { AppRoute } from "../app/shared/routes";

export type BellChimeTone = "normal" | "urgent";
export type BellSoundVolume = "normal" | "soft";

export interface BellSoundPreferences {
  enabled: boolean;
  volume: BellSoundVolume;
}

export const DEFAULT_BELL_SOUND_PREFERENCES: BellSoundPreferences = {
  enabled: true,
  volume: "normal",
};

export const NORMAL_ALERT_CHANNEL_ID = "eflow-alerts-normal";
export const URGENT_ALERT_CHANNEL_ID = "eflow-alerts-urgent";
export const SILENT_ALERT_CHANNEL_ID = "eflow-alerts-silent";
export const NORMAL_BELL_SOUND_FILE = "eflow-bell-normal.wav";
export const URGENT_BELL_SOUND_FILE = "eflow-bell-urgent.wav";

const SOUND_PREF_PREFIX = "eflow.bell-sound:";
const PERMISSION_PROMPTED_KEY = "eflow.local-notif-permission-requested";
const COOLDOWN_MS = 1500;
const DELIVERED_CAP = 80;

let handlerInstalled = false;
let channelsReady = false;
let audioModeReady = false;
let lastChimeAt = 0;
const players: Partial<Record<BellChimeTone, AudioPlayer>> = {};
const deliveredIds = new Set<string>();

/**
 * Installs Expo's foreground notification handler so Android & iOS display
 * system top heads-up banners and play sound even while eFlow is open.
 */
export function ensureForegroundNotificationHandler(): void {
  if (handlerInstalled || Platform.OS === "web") return;
  if (typeof Notifications?.setNotificationHandler !== "function") return;
  handlerInstalled = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async (notification) => {
        const data = notification?.request?.content?.data as
          | { playOsSound?: boolean }
          | undefined;
        return {
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: data?.playOsSound !== false,
          shouldSetBadge: true,
        };
      },
    });
  } catch {
    // Non-fatal in headless or test environments without native module.
  }
}

/**
 * Creates high-importance Android notification channels so alerts drop down
 * as heads-up banners from the top of the screen with eFlow's bell chime.
 */
export async function ensureNativeNotificationChannels(): Promise<void> {
  ensureForegroundNotificationHandler();
  if (channelsReady || Platform.OS !== "android") return;
  if (typeof Notifications?.setNotificationChannelAsync !== "function") return;
  try {
    await Promise.all([
      Notifications.setNotificationChannelAsync(NORMAL_ALERT_CHANNEL_ID, {
        name: "eFlow work updates",
        importance: Notifications.AndroidImportance.HIGH,
        sound: NORMAL_BELL_SOUND_FILE,
        vibrationPattern: [0, 140],
        enableVibrate: true,
        lightColor: "#00006b",
      }),
      Notifications.setNotificationChannelAsync(URGENT_ALERT_CHANNEL_ID, {
        name: "eFlow approvals & urgent alerts",
        importance: Notifications.AndroidImportance.HIGH,
        sound: URGENT_BELL_SOUND_FILE,
        vibrationPattern: [0, 180, 90, 180],
        enableVibrate: true,
        lightColor: "#c92a3a",
      }),
      Notifications.setNotificationChannelAsync(SILENT_ALERT_CHANNEL_ID, {
        name: "eFlow silent banners",
        importance: Notifications.AndroidImportance.HIGH,
        sound: null,
        vibrationPattern: [0, 140],
        enableVibrate: true,
        lightColor: "#00006b",
      }),
    ]);
    channelsReady = true;
  } catch {
    // Keep non-fatal if OS channel creation fails in restricted environments.
  }
}

/**
 * Checks notification permission and asks once on first sign-in if undetermined.
 * Never repeatedly prompts after an explicit denial.
 */
export async function ensureLocalNotificationPermission(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  if (typeof Notifications?.getPermissionsAsync !== "function") return false;
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return true;
    const status = (current as { status?: string }).status;
    if (status === "denied") return false;
    const prompted = await AsyncStorage.getItem(PERMISSION_PROMPTED_KEY);
    if (prompted) return false;
    await AsyncStorage.setItem(PERMISSION_PROMPTED_KEY, "1");
    if (typeof Notifications.requestPermissionsAsync !== "function") {
      return false;
    }
    const requested = await Notifications.requestPermissionsAsync();
    return Boolean(requested.granted);
  } catch {
    return false;
  }
}

export async function readBellSoundPreferences(
  actor?: string,
): Promise<BellSoundPreferences> {
  if (!actor) return DEFAULT_BELL_SOUND_PREFERENCES;
  try {
    const raw = await AsyncStorage.getItem(SOUND_PREF_PREFIX + actor);
    if (!raw) return DEFAULT_BELL_SOUND_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<BellSoundPreferences>;
    return {
      enabled: parsed.enabled !== false,
      volume: parsed.volume === "soft" ? "soft" : "normal",
    };
  } catch {
    return DEFAULT_BELL_SOUND_PREFERENCES;
  }
}

export async function saveBellSoundPreferences(
  actor: string,
  patch: Partial<BellSoundPreferences>,
): Promise<BellSoundPreferences> {
  const current = await readBellSoundPreferences(actor);
  const next: BellSoundPreferences = {
    enabled: patch.enabled ?? current.enabled,
    volume: patch.volume ?? current.volume,
  };
  await AsyncStorage.setItem(SOUND_PREF_PREFIX + actor, JSON.stringify(next));
  return next;
}

function getBellAsset(tone: BellChimeTone): number {
  return tone === "urgent"
    ? (require("../../assets/sounds/eflow-bell-urgent.wav") as number)
    : (require("../../assets/sounds/eflow-bell-normal.wav") as number);
}

/**
 * Plays eFlow's signature synthesized bell chime (matching Web's A5 / A5->C#6 chime).
 * Coalesces rapid notification bursts via a 1.5s cooldown unless `force` is true.
 */
export async function playNativeBellChime(
  tone: BellChimeTone = "normal",
  options: {
    enabled?: boolean;
    volume?: BellSoundVolume;
    force?: boolean;
  } = {},
): Promise<boolean> {
  const { enabled = true, volume = "normal", force = false } = options;
  if (!enabled && !force) return false;

  const now = Date.now();
  if (!force && now - lastChimeAt < COOLDOWN_MS) {
    return false;
  }

  try {
    const expoAudio = require("expo-audio") as {
      createAudioPlayer?: (source: number) => AudioPlayer;
      setAudioModeAsync?: (mode: Record<string, unknown>) => Promise<void>;
    };
    if (typeof expoAudio?.createAudioPlayer !== "function") return false;
    if (!audioModeReady && typeof expoAudio.setAudioModeAsync === "function") {
      audioModeReady = true;
      await expoAudio
        .setAudioModeAsync({
          playsInSilentMode: false,
          interruptionMode: "mixWithOthers",
        })
        .catch(() => {});
    }
    let player = players[tone];
    if (!player) {
      player = expoAudio.createAudioPlayer(getBellAsset(tone));
      players[tone] = player;
    }
    player.volume = volume === "soft" ? 0.45 : 0.9;
    if (typeof player.seekTo === "function") {
      await player.seekTo(0).catch(() => {});
    }
    player.play();
    lastChimeAt = now;
    return true;
  } catch {
    return false;
  }
}

/**
 * Delivers a real OS top heads-up notification banner and rings the eFlow bell
 * chime when a new unread notification arrives via Realtime.
 */
export async function deliverNativeInboxAlert(input: {
  notificationId?: string;
  title: string;
  body: string;
  urgent: boolean;
  route?: AppRoute;
  soundPrefs: BellSoundPreferences;
  appActive: boolean;
}): Promise<{ postedSystemBanner: boolean; playedBell: boolean }> {
  if (input.notificationId) {
    if (deliveredIds.has(input.notificationId)) {
      return { postedSystemBanner: false, playedBell: false };
    }
    deliveredIds.add(input.notificationId);
    if (deliveredIds.size > DELIVERED_CAP) {
      const oldest = deliveredIds.values().next().value;
      if (oldest) deliveredIds.delete(oldest);
    }
  }

  let postedSystemBanner = false;
  let playedBell = false;

  // When active in the foreground, expo-audio plays the exact Web-matched chime
  // at the user's chosen volume (normal / soft) with burst coalescing. Keep the
  // OS banner silent when foregrounded or muted so devices never double-chime.
  if (input.appActive && input.soundPrefs.enabled) {
    playedBell = await playNativeBellChime(input.urgent ? "urgent" : "normal", {
      enabled: input.soundPrefs.enabled,
      volume: input.soundPrefs.volume,
    });
  }

  const useOsSound = input.soundPrefs.enabled && !input.appActive;

  if (
    Platform.OS !== "web" &&
    typeof Notifications?.getPermissionsAsync === "function" &&
    typeof Notifications?.scheduleNotificationAsync === "function"
  ) {
    try {
      const perm = await Notifications.getPermissionsAsync();
      if (perm.granted) {
        await ensureNativeNotificationChannels();
        const soundFile = input.urgent
          ? URGENT_BELL_SOUND_FILE
          : NORMAL_BELL_SOUND_FILE;
        const androidChannelId = useOsSound
          ? input.urgent
            ? URGENT_ALERT_CHANNEL_ID
            : NORMAL_ALERT_CHANNEL_ID
          : SILENT_ALERT_CHANNEL_ID;
        await Notifications.scheduleNotificationAsync({
          content: {
            title: input.title || "eFlow update",
            body: input.body || "Open eFlow to review this update.",
            sound: useOsSound ? soundFile : false,
            data: {
              ...(input.route ? { route: input.route } : {}),
              ...(input.notificationId
                ? { notificationId: input.notificationId }
                : {}),
              playOsSound: useOsSound,
            },
            ...(Platform.OS === "android"
              ? { channelId: androidChannelId }
              : {}),
          },
          trigger: null,
        });
        postedSystemBanner = true;
      }
    } catch {
      postedSystemBanner = false;
    }
  }

  return { postedSystemBanner, playedBell };
}

/** Test-only helper to reset cooldown, dedup cache, and audio player cache. */
export function resetNotificationAlertsForTest(): void {
  handlerInstalled = false;
  channelsReady = false;
  audioModeReady = false;
  lastChimeAt = 0;
  deliveredIds.clear();
  delete players.normal;
  delete players.urgent;
}
