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
import { northstarSiteDefinition } from '../definition';
import { northstarCmsRegistry } from '../registry';
import { northstarApplicationRuntime } from './application-runtime';

const applicationOperationRegistry = createServerOperationRegistry(
  northstarCmsRegistry,
  createPageOperationRegistrations(
    undefined,
    (page) => northstarApplicationRuntime.decoratePage(page),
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
          name: northstarSiteDefinition.organization.name,
          siteName:
            typeof settings.siteName === 'string'
              ? settings.siteName
              : northstarSiteDefinition.name
        },
        brand: presentation.brand?.resolved as ResolvedBrandProfile | undefined,
        siteSeo: presentation.seo?.payload as SiteSeoPayload | undefined
      };
    },
    northstarCmsRegistry
  )
);

export function getOperationRegistry(): ServerOperationRegistry {
  return applicationOperationRegistry;
}

export function invokePageOperation<TId extends keyof PageOperationContract>(
  id: TId,
  input: PageOperationContract[TId]['input'],
  context: OperationContext
): Promise<PageOperationContract[TId]['result']> {
  return applicationOperationRegistry.invoke<
    PageOperationContract[TId]['result']
  >(id, input, context);
}
