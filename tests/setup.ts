import { jest } from "@jest/globals";
import type { ReactNode } from "react";

require("react-native-gesture-handler/jestSetup");
jest.mock("react-native-gesture-handler", () => ({
  ...jest.requireActual<typeof import("react-native-gesture-handler")>(
    "react-native-gesture-handler",
  ),
  GestureDetector: ({ children }: { children: ReactNode }) => children,
}));
jest.mock("react-native-worklets", () =>
  require("react-native-worklets/src/mock"),
);
jest.mock("react-native-reanimated", () =>
  require("react-native-reanimated/mock"),
);
jest.mock(
  "react-native-safe-area-context",
  () => require("react-native-safe-area-context/jest/mock").default,
);
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@react-native-community/netinfo", () =>
  require("@react-native-community/netinfo/jest/netinfo-mock"),
);
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: "device",
}));
jest.mock("expo-audio", () => ({
  createAudioPlayer: jest.fn(() => ({
    volume: 1,
    play: jest.fn(),
    pause: jest.fn(),
    seekTo: jest.fn(async () => {}),
    release: jest.fn(),
  })),
  setAudioModeAsync: jest.fn(async () => {}),
}));
