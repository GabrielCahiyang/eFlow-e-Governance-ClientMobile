import {nativeWindow as __nativeWindow,nativeDocument as __nativeDocument} from '../../../../platform/webRuntime';
import { useEffect, useRef } from 'react';
export interface VisibleReadOptions {
    intervalMs?: number;
    minResumeGapMs?: number;
}
/** Recheck authorized reads after reconnect or when a visible tab misses an event. */
export function useVisibleRead(refresh: () => void, enabled = true, options?: VisibleReadOptions) {
    const intervalMs = options?.intervalMs ?? 60000;
    const minResumeGapMs = options?.minResumeGapMs ?? 10000;
    const latest = useRef(refresh);
    latest.current = refresh;
    useEffect(() => {
        if (!enabled)
            return;
        let lastCheckedAt = Date.now();
        const run = (minGapMs: number) => {
            if (__nativeDocument.visibilityState !== 'visible')
                return;
            const now = Date.now();
            if (now - lastCheckedAt < minGapMs)
                return;
            lastCheckedAt = now;
            latest.current();
        };
        const checkResume = () => run(minResumeGapMs);
        const checkOnline = () => run(0);
        const timer = __nativeWindow.setInterval(() => run(intervalMs - 1000), intervalMs);
        __nativeWindow.addEventListener('focus', checkResume);
        __nativeWindow.addEventListener('online', checkOnline);
        __nativeDocument.addEventListener('visibilitychange', checkResume);
        return () => {
            __nativeWindow.clearInterval(timer);
            __nativeWindow.removeEventListener('focus', checkResume);
            __nativeWindow.removeEventListener('online', checkOnline);
            __nativeDocument.removeEventListener('visibilitychange', checkResume);
        };
    }, [enabled, intervalMs, minResumeGapMs]);
}
