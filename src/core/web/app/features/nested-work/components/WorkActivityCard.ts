// Type declarations extracted from the web presentation module.


import type { ReactNode } from 'react';
import type { WorkEvent } from '../services/workTreeService';
import type { WorkEventPresentation } from '../selectors/workEventPresentation';
export type WorkActivityExtraKind = 'progress_update' | 'blocker' | 'completion' | 'submission';
export interface WorkActivityAttachment {
    id?: string;
    fileName: string;
    filePath: string;
}
export interface WorkActivityExtraEntry {
    id: string;
    kind: WorkActivityExtraKind;
    actorName: string;
    title: string;
    occurredAt: string | number;
    badge?: string;
    badgeTone?: 'info' | 'warning' | 'success' | 'danger';
    note?: string;
    blockerCategory?: string;
    blocker?: string;
    nextStep?: string;
    reviewerLine?: string;
    decisionAt?: string | number;
    decisionFeedback?: string;
    attachments?: WorkActivityAttachment[];
    renderAttachment?: (attachment: WorkActivityAttachment) => ReactNode;
}