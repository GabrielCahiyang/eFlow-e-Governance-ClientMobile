// Type declarations extracted from the web presentation module.


import type { ReviewKind } from '../reviewView';
export type { ReviewKind } from '../reviewView';
export interface ReviewKindSwitchProps {
    active: ReviewKind;
    onChange: (next: ReviewKind) => void;
    includeBudget?: boolean;
    includeMembership?: boolean;
    counts?: Partial<Record<ReviewKind, number>>;
}