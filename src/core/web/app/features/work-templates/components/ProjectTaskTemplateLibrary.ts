// Type declarations extracted from the web presentation module.
import type {ProjectTaskTemplate} from '../projectTaskTemplates';

interface ProjectTaskTemplateLibraryProps {
    onTemplatesChanged?: (saved?: ProjectTaskTemplate) => void;
    initialCreate?: boolean;
    compactHeader?: boolean;
}