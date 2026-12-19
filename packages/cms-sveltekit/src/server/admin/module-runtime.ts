import type {
  AdminNavigationContribution,
  ApplicationModuleRuntime
} from '@carlinacms/core/application-runtime';

/** A module runtime whose only contribution is administration navigation. */
export interface AdminNavigationRuntime extends ApplicationModuleRuntime {
  adminNavigation(): Promise<AdminNavigationContribution[]>;
}

/**
 * An application module runtime whose only contribution is private
 * administration navigation. `moduleId` identifies the runtime; each entry
 * keeps its own module id, labels, icon and required role. The runtime is
 * frozen, and every call hands out fresh copies of the entries, so a caller
 * that changes what it received cannot change what the next caller sees.
 */
export function adminNavigationRuntime(
  moduleId: string,
  navigation: readonly AdminNavigationContribution[]
): AdminNavigationRuntime {
  const entries = structuredClone(navigation);
  return Object.freeze({
    moduleId,
    async adminNavigation() {
      return structuredClone(entries) as AdminNavigationContribution[];
    }
  });
}
