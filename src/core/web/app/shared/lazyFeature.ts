// Type declarations extracted from the web presentation module.
import type {ComponentType} from "react";
import type {ComponentProps} from "react";
import type {ReactNode} from "react";

class ViewModuleLoadError extends Error {
    constructor() {
        super("This view could not be loaded.");
    }
}