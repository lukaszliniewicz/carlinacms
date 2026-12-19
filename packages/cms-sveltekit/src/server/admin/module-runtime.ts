import type {
  AdminNavigationContribution,
  ApplicationModuleRuntime
} from '@carlinacms/core/application-runtime';

/**
 * An application module runtime whose only contribution is private
 * administration navigation. `moduleId` identifies the runtime; each entry
 * keeps its own module id, labels, icon and required role.
 */
export function adminNavigationRuntime(
  moduleId: string,
  navigation: readonly AdminNavigationContribution[]
): ApplicationModuleRuntime {
  return {
    moduleId,
    async adminNavigation() {
      return [...navigation];
    }
  };
}
