import {nativeWindow as __nativeWindow} from '../../../../platform/webRuntime';
import { NAVIGATION_LOCATION_EVENT, pushNavigationHistory } from "./navigationHistory";
export const SKIP_LANDING_STORAGE_KEY = "eflow.skip_landing_page.v1";
export const LANDING_PREFERENCE_EVENT = "eflow:landing-preference-changed";
let allowLandingForCurrentRootVisit = false;
export function readSkipLandingPreference(): boolean {
    try {
        if (typeof __nativeWindow !== "undefined" && __nativeWindow.localStorage) {
            return __nativeWindow.localStorage.getItem(SKIP_LANDING_STORAGE_KEY) === "1";
        }
    }
    catch {
        // Ignore storage read errors in restricted environments
    }
    return false;
}
export function writeSkipLandingPreference(skip: boolean): void {
    try {
        if (typeof __nativeWindow !== "undefined" && __nativeWindow.localStorage) {
            if (skip) {
                __nativeWindow.localStorage.setItem(SKIP_LANDING_STORAGE_KEY, "1");
            }
            else {
                __nativeWindow.localStorage.removeItem(SKIP_LANDING_STORAGE_KEY);
            }
        }
    }
    catch {
        // Ignore storage write errors in restricted environments
    }
    if (typeof __nativeWindow !== "undefined") {
        __nativeWindow.dispatchEvent(new Event(LANDING_PREFERENCE_EVENT));
    }
}
export function isExplicitLandingVisitActive(): boolean {
    return allowLandingForCurrentRootVisit;
}
export function clearExplicitLandingVisit(): void {
    allowLandingForCurrentRootVisit = false;
}
/** Explicitly open the landing page at `/` even if the user enabled "Skip landing page". */
export function openLandingPageExplicitly(): void {
    allowLandingForCurrentRootVisit = true;
    if (typeof __nativeWindow === "undefined")
        return;
    if (__nativeWindow.location.pathname === "/" || __nativeWindow.location.pathname === "") {
        __nativeWindow.dispatchEvent(new Event(NAVIGATION_LOCATION_EVENT));
    }
    else {
        pushNavigationHistory("/");
    }
}
