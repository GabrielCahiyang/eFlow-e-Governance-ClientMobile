import { useEffect } from "react";
import { AppState, Linking, Platform } from "react-native";
import * as Notifications from "expo-notifications";
import Bell from "lucide-react-native/icons/bell";
import BellRing from "lucide-react-native/icons/bell-ring";
import Settings from "lucide-react-native/icons/settings";
import Volume2 from "lucide-react-native/icons/volume-2";
import VolumeX from "lucide-react-native/icons/volume-x";
import {
  Button,
  Card,
  Choice,
  ErrorState,
  LabelValue,
  Loading,
  Notice,
  Row,
} from "../../components/ui";
import { useTheme } from "../../components/ui/Appearance";
import { useAuth } from "../authentication";
import { useFacts } from "../../shared/useFacts";
import { useToast } from "../../components/ui/Toast";
import { useAction } from "../../shared/useAction";
import type { AppRoute } from "../../shared/routes";
import { nativeWindow } from "../../../platform/webRuntime";
import { enablePush, disablePush, pushEnabled } from "../../../platform/push";
import {
  DEFAULT_BELL_SOUND_PREFERENCES,
  playNativeBellChime,
  readBellSoundPreferences,
  saveBellSoundPreferences,
  type BellSoundVolume,
} from "../../../platform/notificationAlerts";
import { bellSoundChangedEvent } from "./useInboxIndicator";

function extractNotificationRoute(
  response: Notifications.NotificationResponse | null | undefined,
): AppRoute | undefined {
  const raw = response?.notification?.request?.content?.data as
    | { route?: unknown }
    | undefined;
  if (
    raw?.route &&
    typeof raw.route === "object" &&
    typeof (raw.route as { name?: unknown }).name === "string"
  ) {
    return raw.route as AppRoute;
  }
  return undefined;
}

export function PushSettings() {
  const palette = useTheme(),
    { profile } = useAuth(),
    { toast } = useToast(),
    actor = profile!.id,
    facts = useFacts("push:" + actor, () => pushEnabled(actor)),
    soundFacts = useFacts("bell-sound:" + actor, () =>
      readBellSoundPreferences(actor),
    ),
    action = useAction(),
    soundAction = useAction({ requireAccess: false });
  const ready = !facts.error && facts.data !== undefined;
  const soundPrefs = soundFacts.data ?? DEFAULT_BELL_SOUND_PREFERENCES;

  const updateSound = (
    patch: Partial<{ enabled: boolean; volume: BellSoundVolume }>,
    ringOnSave = false,
  ) =>
    void soundAction.run(async () => {
      const saved = await saveBellSoundPreferences(actor, patch);
      nativeWindow.dispatchEvent({ type: bellSoundChangedEvent });
      await soundFacts.refresh();
      if (ringOnSave && saved.enabled) {
        await playNativeBellChime("normal", {
          enabled: true,
          volume: saved.volume,
          force: true,
        });
      }
      toast(
        saved.enabled
          ? `Notification bell sound on (${saved.volume}).`
          : "Notification bell sound muted.",
        "success",
      );
    });

  return (
    <>
      <Card title="Device push notifications">
        {facts.loading && !ready && (
          <Loading label="Checking push settings" layout="summary" />
        )}
        {ready && (
          <>
            <LabelValue label="Push alerts" value={facts.data ? "On" : "Off"} />
            <Notice>
              Alerts drop down as device notifications and open straight to the
              update in eFlow.
            </Notice>
          </>
        )}
        <Row>
          <Button
            busy={action.busy}
            disabled={!ready}
            icon={<Bell size={15} color={palette.onPrimary} />}
            onPress={() =>
              void action.run(async () => {
                if (!ready) return;
                if (facts.data) {
                  await disablePush(actor);
                  toast("Push alerts turned off.", "success");
                } else {
                  await enablePush(actor);
                  toast("Push alerts turned on.", "success");
                }
                await facts.refresh();
              })
            }
          >
            {facts.data ? "Turn off push alerts" : "Turn on push alerts"}
          </Button>
          <Button
            variant="outline"
            icon={<Settings size={15} color={palette.primary} />}
            onPress={() => void Linking.openSettings()}
          >
            Device settings
          </Button>
        </Row>
        {!!(facts.error || action.error) && (
          <ErrorState
            error={facts.error || action.error}
            retry={facts.error ? () => void facts.refresh() : undefined}
          />
        )}
      </Card>

      <Card
        title="Notification bell sound"
        icon={
          soundPrefs.enabled ? (
            <Volume2 size={16} color={palette.primary} />
          ) : (
            <VolumeX size={16} color={palette.muted} />
          )
        }
        badge={soundPrefs.enabled ? "On" : "Muted"}
      >
        <LabelValue
          label="eFlow bell chime"
          value={
            soundPrefs.enabled
              ? `On · ${soundPrefs.volume === "soft" ? "Soft" : "Normal"} volume`
              : "Muted"
          }
        />
        <Notice>
          Uses the same warm bell chime as eFlow Web (two-note chime for urgent
          approvals and single chime for updates).
        </Notice>
        {soundPrefs.enabled && (
          <Choice
            label="Chime volume"
            value={soundPrefs.volume}
            searchable={false}
            options={[
              { value: "normal", label: "Normal" },
              { value: "soft", label: "Soft" },
            ]}
            onChange={(value: BellSoundVolume) =>
              updateSound({ volume: value }, true)
            }
          />
        )}
        <Row>
          <Button
            variant={soundPrefs.enabled ? "outline" : "primary"}
            busy={soundAction.busy}
            icon={
              soundPrefs.enabled ? (
                <VolumeX size={15} color={palette.primary} />
              ) : (
                <Volume2 size={15} color={palette.onPrimary} />
              )
            }
            onPress={() =>
              updateSound({ enabled: !soundPrefs.enabled }, !soundPrefs.enabled)
            }
          >
            {soundPrefs.enabled ? "Mute bell sound" : "Turn on bell sound"}
          </Button>
          <Button
            variant="outline"
            disabled={!soundPrefs.enabled || soundAction.busy}
            icon={<BellRing size={15} color={palette.primary} />}
            onPress={() => {
              void playNativeBellChime("urgent", {
                enabled: true,
                volume: soundPrefs.volume,
                force: true,
              });
            }}
          >
            Test bell
          </Button>
        </Row>
      </Card>
    </>
  );
}

export function usePushInbox(onOpen: (route?: AppRoute) => void) {
  const { profile } = useAuth();
  useEffect(() => {
    if (!profile || Platform.OS === "web") return;
    let active = true;
    const received = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        if (active) onOpen(extractNotificationRoute(response));
      },
    );
    void Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (active && response) {
          onOpen(extractNotificationRoute(response));
          void Notifications.clearLastNotificationResponseAsync();
        }
      })
      .catch(() => {});
    const app = AppState.addEventListener("change", (state) => {
      if (state === "active")
        void pushEnabled(profile.id)
          .then((enabled) => {
            if (enabled) return enablePush(profile.id);
          })
          .catch(() => {});
    });
    return () => {
      active = false;
      received.remove();
      app.remove();
    };
  }, [profile?.id]);
}
