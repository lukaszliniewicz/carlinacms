import type { CmsModule } from '@carlinacms/core/cms-registry';

/** Creation overlays replace this narrow, browser-safe module selection seam. */
export const selectedCmsModules = [] as const satisfies readonly CmsModule[];
