// Type declarations extracted from the web presentation module.
import type {ReactNode} from 'react';
import type {StatusDefinition} from './statusDefinitions';

type StatusCatalog = {
    definitions: readonly StatusDefinition[];
    ready: boolean;
    error: string;
    save: (definition: StatusDefinition) => Promise<void>;
};