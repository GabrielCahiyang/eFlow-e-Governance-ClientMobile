import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { supabase } from "../../../platform/supabase";
import { nativeWindow } from "../../../platform/webRuntime";
import {
  DEFAULT_BELL_SOUND_PREFERENCES,
  deliverNativeInboxAlert,
  ensureLocalNotificationPermission,
  ensureNativeNotificationChannels,
  readBellSoundPreferences,
  type BellSoundPreferences,
} from "../../../platform/notificationAlerts";
import { URGENT_NOTIFICATION_TYPES } from "../../../core/web/app/features/notifications/inboxFilters";
import { createLiveRefreshController } from "../../shared/liveUpdates";
import { createPostgresChannel } from "../../shared/postgresChannel";
import { useToast } from "../../components/ui/Toast";
import { useFacts } from "../../shared/useFacts";
import { inboxUpdateRoute } from "./inboxDestinations";
import { workUpdateTitle } from "./inboxPresentation";
import { readInboxNotification } from "./inboxUpdates";
import {
  fetchInboxUnreadCounts,
  type InboxCountsState,
} from "./useInboxCounts";

export const inboxReadEvent = "eflow:inbox-read";
export const bellSoundChangedEvent = "eflow:bell-sound-changed";

const URGENT_TYPES = new Set<string>(URGENT_NOTIFICATION_TYPES);

/**
 * The single live source of unread Inbox counts + real-time native alert delivery:
 * one small count query refreshed by realtime (bursts coalesced) and local read
 * events, plus Web-matched bell chime & top OS heads-up banner notifications on
 * incoming unread alerts.
 */
export function useInboxIndicator(
  actor?: string,
  role?: string,
): InboxCountsState & { unread: number } {
  const { toast } = useToast();
  const soundPrefsRef = useRef<BellSoundPreferences>(
    DEFAULT_BELL_SOUND_PREFERENCES,
  );
  const { data, error, refresh, refreshIfStale } = useFacts(
    "mobile-inbox-unread-counts:" + actor,
    () => fetchInboxUnreadCounts(actor!),
    !!actor,
  );

  useEffect(() => {
    if (!actor) return;
    let active = true;
    const syncSoundPrefs = () => {
      void readBellSoundPreferences(actor).then((prefs) => {
        if (active) soundPrefsRef.current = prefs;
      });
    };
    syncSoundPrefs();
    void ensureNativeNotificationChannels();
    void ensureLocalNotificationPermission();
    nativeWindow.addEventListener(bellSoundChangedEvent, syncSoundPrefs);
    return () => {
      active = false;
      nativeWindow.removeEventListener(bellSoundChangedEvent, syncSoundPrefs);
    };
  }, [actor]);

  useEffect(() => {
    if (!actor) return;
    const sync = () => void refresh();
    const live = createLiveRefreshController({
      onRefresh: sync,
      // Several notifications often arrive together; count once per burst.
      debounceMs: 500,
      maxWaitMs: 3_000,
      hasRealtime: true,
    });
    const channel = createPostgresChannel("mobile-inbox-indicator:" + actor)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: "user_id=eq." + actor,
        },
        (event) => {
          const row = event.new as Record<string, unknown>;
          if (
            event.eventType === "INSERT" &&
            row &&
            "user_id" in row &&
            row.user_id === actor &&
            !row.read
          ) {
            const notif = readInboxNotification(row);
            const title = workUpdateTitle(notif.title || "eFlow update");
            const body =
              notif.message?.trim() || "Open Inbox to view this update.";
            const urgent = URGENT_TYPES.has(notif.type);
            const route = role ? inboxUpdateRoute(notif, role) : undefined;
            const appActive = AppState.currentState === "active";

            void deliverNativeInboxAlert({
              notificationId: notif.id,
              title,
              body,
              urgent,
              route,
              soundPrefs: soundPrefsRef.current,
              appActive,
            }).then(({ postedSystemBanner }) => {
              // Fall back to an in-app top toast when OS notification permission
              // is not granted yet so foreground alerts never disappear silently.
              if (!postedSystemBanner && appActive) {
                toast({
                  eyebrow: urgent ? "Action required" : "Inbox",
                  title,
                  message: body,
                  type: urgent ? "warning" : "info",
                  icon: "bell",
                });
              }
            });
          }
          live.schedule();
        },
      )
      .subscribe(live.onChannelStatus);
    nativeWindow.addEventListener(inboxReadEvent, sync);
    return () => {
      nativeWindow.removeEventListener(inboxReadEvent, sync);
      live.dispose();
      void supabase.removeChannel(channel);
    };
  }, [actor, role, refresh, toast]);
  return {
    data: actor && !error ? data : undefined,
    refresh,
    refreshIfStale,
    unread: actor && !error ? (data?.all ?? 0) : 0,
  };
}
