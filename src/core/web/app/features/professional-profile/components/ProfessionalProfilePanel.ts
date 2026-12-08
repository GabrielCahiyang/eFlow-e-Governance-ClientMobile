// Type declarations extracted from the web presentation module.
import type {ProfessionalProfile} from '../types';
import type {ProfessionalValues} from '../types';
import type {PdsDocument} from '../types';

type ProfileBusyAction = 'save' | 'save_confirm' | 'confirm' | 'upload' | 'refresh' | `draft:${string}` | `retry:${string}` | `download:${string}` | null;