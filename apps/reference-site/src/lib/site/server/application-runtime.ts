import { createApplicationRuntime } from '@carlinacms/core/application-runtime';
import { setServerApplicationRuntime } from '@carlinacms/sveltekit/server/application-runtime';
import { siteBaselineHealthRuntime } from '@carlinacms/sveltekit/server/site-baseline';
import { northstarSiteRuntime } from '../runtime';
import { siteCapabilityHealthRuntime } from './capability-runtime';

export const northstarApplicationRuntime = createApplicationRuntime([
  northstarSiteRuntime,
  siteCapabilityHealthRuntime,
  siteBaselineHealthRuntime
]);

setServerApplicationRuntime(northstarApplicationRuntime);
