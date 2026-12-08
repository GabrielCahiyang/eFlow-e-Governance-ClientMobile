// Type declarations extracted from the web presentation module.


export type EarlyStartTier = 'near' | 'weeks' | 'far';
export interface EarlyStartModalConfig {
    tier: EarlyStartTier;
    daysEarly: number;
    title: string;
    headline: string;
    description: string;
    requireReason: boolean;
    requireAcknowledge: boolean;
    confirmLabel: string;
}