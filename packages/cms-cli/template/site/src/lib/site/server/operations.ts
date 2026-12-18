import {
  createPageOperationRegistrations,
  createServerOperationRegistry,
  type PageOperationContract
} from '@carlinacms/sveltekit/server/operations';
import type {
  OperationContext,
  ServerOperationRegistry
} from '@carlinacms/sveltekit/server/operations';
import { getSettings } from '@carlinacms/sveltekit/server/content/repository';
import { readSitePresentation } from '@carlinacms/sveltekit/server/presentation-service';
import type { ResolvedBrandProfile } from '@carlinacms/core/brand';
import type { SiteSeoPayload } from '@carlinacms/core/site-seo';
import { siteDefinition } from '../definition';
import { siteCmsRegistry } from '../registry';
import { applicationRuntime } from './application-runtime';
import { provideSiteOperationRegistry, siteComposition } from './composition';

const operationRegistry = createServerOperationRegistry(siteCmsRegistry, [
  ...createPageOperationRegistrations(
    undefined,
    (page) => applicationRuntime.decoratePage(page),
    async (locale) => {
      const [settings, presentation] = await Promise.all([
        getSettings(locale),
        readSitePresentation(locale)
      ]);
      return {
        defaultSocialImage:
          typeof settings.defaultSocialImage === 'string'
            ? settings.defaultSocialImage
            : undefined,
        organization: {
          name: siteDefinition.organization.name,
          siteName:
            typeof settings.siteName === 'string'
              ? settings.siteName
              : siteDefinition.name
        },
        brand: presentation.brand?.resolved as ResolvedBrandProfile | undefined,
        siteSeo: presentation.seo?.payload as SiteSeoPayload | undefined
      };
    },
    siteCmsRegistry
  ),
  ...siteComposition.operations
]);

provideSiteOperationRegistry(operationRegistry);

export function getOperationRegistry(): ServerOperationRegistry {
  return operationRegistry;
}

export function invokePageOperation<TId extends keyof PageOperationContract>(
  id: TId,
  input: PageOperationContract[TId]['input'],
  context: OperationContext
): Promise<PageOperationContract[TId]['result']> {
  return operationRegistry.invoke<PageOperationContract[TId]['result']>(
    id,
    input,
    context
  );
}
