// Type declarations extracted from the web presentation module.
import type {WorkEvent} from '../services/workTreeService';
import type {WorkActivityFocus} from '../selectors/workActivityScope';
import type {WorkActivityExtraEntry} from './WorkActivityCard';

import type { WorkTreeSnapshot } from '../types';
export type { WorkActivityExtraEntry, WorkActivityExtraKind, WorkActivityAttachment } from './WorkActivityCard';
type ActivityDateFilter = 'all' | 'today' | 'last_7_days' | 'last_30_days';
type ActivitySortOrder = 'newest' | 'oldest';