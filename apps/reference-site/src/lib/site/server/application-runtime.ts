import { createApplicationRuntime } from '@carlinacms/core/application-runtime';
import { setServerApplicationRuntime } from '@carlinacms/sveltekit/server/application-runtime';
import { createCollectionsRuntime } from '@carlinacms/sveltekit/server/collections/public';
import { siteBaselineHealthRuntime } from '@carlinacms/sveltekit/server/site-baseline';
import { northstarSiteRuntime } from '../runtime';
import { siteCapabilityHealthRuntime } from './capability-runtime';

export const northstarApplicationRuntime = createApplicationRuntime([
  northstarSiteRuntime,
  siteCapabilityHealthRuntime,
  createCollectionsRuntime(),
  siteBaselineHealthRuntime
]);

setServerApplicationRuntime(northstarApplicationRuntime);
