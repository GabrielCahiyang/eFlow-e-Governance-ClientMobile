import { beforeEach, expect, jest, test } from "@jest/globals";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import { createAudioPlayer } from "expo-audio";
import {
  NORMAL_ALERT_CHANNEL_ID,
  NORMAL_BELL_SOUND_FILE,
  SILENT_ALERT_CHANNEL_ID,
  URGENT_ALERT_CHANNEL_ID,
  URGENT_BELL_SOUND_FILE,
  deliverNativeInboxAlert,
  playNativeBellChime,
  readBellSoundPreferences,
  resetNotificationAlertsForTest,
  saveBellSoundPreferences,
} from "../notificationAlerts";

const mockPlay = jest.fn();
const mockSeekTo = jest.fn(async () => {});
const mockPlayer = {
  volume: 1,
  play: mockPlay,
  seekTo: mockSeekTo,
};

jest.mock("expo-audio", () => ({
  createAudioPlayer: jest.fn(() => mockPlayer),
  setAudioModeAsync: jest.fn(async () => {}),
}));

jest.mock("expo-notifications", () => ({
  AndroidImportance: { HIGH: 4, DEFAULT: 3 },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(async () => ({ granted: true, status: "granted" })),
  requestPermissionsAsync: jest.fn(async () => ({
    granted: true,
    status: "granted",
  })),
  scheduleNotificationAsync: jest.fn(async () => "local-id-1"),
}));

beforeEach(async () => {
  jest.clearAllMocks();
  resetNotificationAlertsForTest();
  await AsyncStorage.clear();
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({
    granted: true,
    status: "granted",
  } as never);
});

test("deliverNativeInboxAlert posts a silent OS top banner while foreground expo-audio plays the bell once (no double chime)", async () => {
  const originalOS = Platform.OS;
  Object.defineProperty(Platform, "OS", { value: "android", configurable: true });
  try {
    const result = await deliverNativeInboxAlert({
      notificationId: "notif-1",
      title: "Approval needed",
      body: "Task Q4 Report awaits Stage 1 approval.",
      urgent: true,
      route: { name: "task", id: "task-1", view: "review" },
      soundPrefs: { enabled: true, volume: "normal" },
      appActive: true,
    });

    expect(result).toEqual({ postedSystemBanner: true, playedBell: true });
    expect(Notifications.setNotificationHandler).toHaveBeenCalledTimes(1);
    expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledWith(
      URGENT_ALERT_CHANNEL_ID,
      expect.objectContaining({
        importance: Notifications.AndroidImportance.HIGH,
        sound: URGENT_BELL_SOUND_FILE,
      }),
    );
    expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledWith(
      SILENT_ALERT_CHANNEL_ID,
      expect.objectContaining({
        importance: Notifications.AndroidImportance.HIGH,
        sound: null,
      }),
    );
    // Foreground banner uses the silent high-importance channel so expo-audio
    // plays the exact bell once at user volume without a double-chime echo.
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith({
      content: expect.objectContaining({
        title: "Approval needed",
        body: "Task Q4 Report awaits Stage 1 approval.",
        sound: false,
        channelId: SILENT_ALERT_CHANNEL_ID,
        data: {
          notificationId: "notif-1",
          route: { name: "task", id: "task-1", view: "review" },
          playOsSound: false,
        },
      }),
      trigger: null,
    });
    expect(createAudioPlayer).toHaveBeenCalledTimes(1);
    expect(mockPlayer.volume).toBe(0.9);
    expect(mockPlay).toHaveBeenCalledTimes(1);

    // Duplicate delivery of same notificationId is ignored
    const dup = await deliverNativeInboxAlert({
      notificationId: "notif-1",
      title: "Approval needed",
      body: "Duplicate",
      urgent: true,
      soundPrefs: { enabled: true, volume: "normal" },
      appActive: true,
    });
    expect(dup).toEqual({ postedSystemBanner: false, playedBell: false });
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  } finally {
    Object.defineProperty(Platform, "OS", {
      value: originalOS,
      configurable: true,
    });
  }
});

test("deliverNativeInboxAlert uses OS urgent bell channel when app is backgrounded", async () => {
  const originalOS = Platform.OS;
  Object.defineProperty(Platform, "OS", { value: "android", configurable: true });
  try {
    const result = await deliverNativeInboxAlert({
      notificationId: "notif-bg-1",
      title: "Cash release ready",
      body: "Approved advance is ready.",
      urgent: true,
      soundPrefs: { enabled: true, volume: "normal" },
      appActive: false,
    });

    expect(result).toEqual({ postedSystemBanner: true, playedBell: false });
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith({
      content: expect.objectContaining({
        sound: URGENT_BELL_SOUND_FILE,
        channelId: URGENT_ALERT_CHANNEL_ID,
        data: expect.objectContaining({
          notificationId: "notif-bg-1",
          playOsSound: true,
        }),
      }),
      trigger: null,
    });
    expect(mockPlay).not.toHaveBeenCalled();
  } finally {
    Object.defineProperty(Platform, "OS", {
      value: originalOS,
      configurable: true,
    });
  }
});

test("deliverNativeInboxAlert respects muted sound preferences using the silent Android channel", async () => {
  const originalOS = Platform.OS;
  Object.defineProperty(Platform, "OS", { value: "android", configurable: true });
  try {
    const result = await deliverNativeInboxAlert({
      notificationId: "notif-2",
      title: "New message",
      body: "Ana sent a comment.",
      urgent: false,
      soundPrefs: { enabled: false, volume: "soft" },
      appActive: false,
    });

    expect(result).toEqual({ postedSystemBanner: true, playedBell: false });
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith({
      content: expect.objectContaining({
        sound: false,
        channelId: SILENT_ALERT_CHANNEL_ID,
      }),
      trigger: null,
    });
    expect(mockPlay).not.toHaveBeenCalled();
    expect(NORMAL_ALERT_CHANNEL_ID).toBe("eflow-alerts-normal");
  } finally {
    Object.defineProperty(Platform, "OS", {
      value: originalOS,
      configurable: true,
    });
  }
});

test("playNativeBellChime enforces burst cooldown, honors soft volume, and allows force test", async () => {
  const first = await playNativeBellChime("normal", {
    enabled: true,
    volume: "soft",
  });
  expect(first).toBe(true);
  expect(mockPlayer.volume).toBe(0.45);

  const rapidSecond = await playNativeBellChime("normal", {
    enabled: true,
    volume: "soft",
  });
  expect(rapidSecond).toBe(false);

  const forcedTest = await playNativeBellChime("urgent", {
    enabled: true,
    volume: "normal",
    force: true,
  });
  expect(forcedTest).toBe(true);
  expect(mockPlayer.volume).toBe(0.9);
  expect(NORMAL_BELL_SOUND_FILE).toBe("eflow-bell-normal.wav");
});

test("bell sound preferences persist per actor in AsyncStorage", async () => {
  expect(await readBellSoundPreferences("user-1")).toEqual({
    enabled: true,
    volume: "normal",
  });

  await saveBellSoundPreferences("user-1", { enabled: false, volume: "soft" });
  expect(await readBellSoundPreferences("user-1")).toEqual({
    enabled: false,
    volume: "soft",
  });
  expect(await readBellSoundPreferences("user-2")).toEqual({
    enabled: true,
    volume: "normal",
  });
});
