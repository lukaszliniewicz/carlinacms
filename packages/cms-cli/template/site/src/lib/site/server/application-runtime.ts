import { createApplicationRuntime } from '@carlinacms/core/application-runtime';
import { setServerApplicationRuntime } from '@carlinacms/sveltekit/server/application-runtime';
import { durableWorkHealthRuntime } from '@carlinacms/sveltekit/server/durable-work';
import { siteBaselineHealthRuntime } from '@carlinacms/sveltekit/server/site-baseline';
import { siteRuntime } from '../runtime';
import {
  createSiteCompositionHealthRuntime,
  siteCapabilityHealthRuntime
} from './capability-runtime';
import { siteComposition } from './composition';

export const applicationRuntime = createApplicationRuntime([
  siteRuntime,
  siteCapabilityHealthRuntime,
  createSiteCompositionHealthRuntime(siteComposition),
  siteBaselineHealthRuntime,
  // The queue tables are core schema, so every site can report them.
  durableWorkHealthRuntime,
  ...siteComposition.runtimes
]);

setServerApplicationRuntime(applicationRuntime);
