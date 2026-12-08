import {nativeWindow as __nativeWindow,nativeDocument as __nativeDocument} from '../../../../../platform/webRuntime';
export type DateDisplayFormat = "dmy" | "mdy" | "iso";
export type TimeDisplayFormat = "12h" | "24h";
export type WeekStartDay = "monday" | "sunday";
export type InterfaceDensity = "comfortable" | "compact";
export type MotionMode = "system" | "reduced";
export type NotificationSoundVolume = "normal" | "soft";
export interface PersonalSettings {
    dateFormat: DateDisplayFormat;
    timeFormat: TimeDisplayFormat;
    weekStartsOn: WeekStartDay;
    density: InterfaceDensity;
    motion: MotionMode;
    defaultNotificationTab: "all" | "unread";
    defaultNotificationCategory: "all" | "urgent" | "reviews" | "assignments" | "finance";
    notificationSoundEnabled: boolean;
    notificationSoundVolume: NotificationSoundVolume;
    desktopNotificationsEnabled: boolean;
}
export const PERSONAL_SETTINGS_CHANGED_EVENT = "eflow:personal-settings-changed";
export const DEFAULT_PERSONAL_SETTINGS: PersonalSettings = {
    dateFormat: "dmy",
    timeFormat: "12h",
    weekStartsOn: "monday",
    density: "comfortable",
    motion: "system",
    defaultNotificationTab: "all",
    defaultNotificationCategory: "all",
    notificationSoundEnabled: true,
    notificationSoundVolume: "normal",
    desktopNotificationsEnabled: false,
};
const STORAGE_PREFIX = "eflow:personal-settings:v1:";
export function readPersonalSettings(userId?: string): PersonalSettings {
    if (!userId || typeof __nativeWindow.localStorage === "undefined") {
        return DEFAULT_PERSONAL_SETTINGS;
    }
    try {
        const raw = __nativeWindow.localStorage.getItem(`${STORAGE_PREFIX}${userId}`);
        if (!raw)
            return DEFAULT_PERSONAL_SETTINGS;
        const parsed = JSON.parse(raw) as Partial<PersonalSettings>;
        return { ...DEFAULT_PERSONAL_SETTINGS, ...parsed };
    }
    catch {
        return DEFAULT_PERSONAL_SETTINGS;
    }
}
export function applyDisplayPreferences(settings: Pick<PersonalSettings, "density" | "motion">): void {
    if (typeof __nativeDocument === "undefined")
        return;
    __nativeDocument.documentElement.dataset.density = settings.density;
    __nativeDocument.documentElement.dataset.motion = settings.motion;
}
export function savePersonalSettings(userId: string | undefined, patch: Partial<PersonalSettings>): PersonalSettings {
    const next = { ...readPersonalSettings(userId), ...patch };
    applyDisplayPreferences(next);
    if (userId && typeof __nativeWindow.localStorage !== "undefined") {
        try {
            __nativeWindow.localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(next));
        }
        catch {
            // Non-fatal if storage quota is unavailable.
        }
    }
    if (typeof __nativeWindow !== "undefined") {
        __nativeWindow.dispatchEvent(new CustomEvent(PERSONAL_SETTINGS_CHANGED_EVENT, {
            detail: { userId, settings: next },
        }));
    }
    return next;
}
