import { brandMediaForDisplay } from '@carlinacms/core/brand';
import { siteDefinition } from './definition';

export interface HeaderBrand {
  readonly name: string;
  /** The logo uploaded in the administration; without one the name stands alone. */
  readonly logo?: {
    readonly path: string;
    readonly width: number;
    readonly height: number;
    readonly alt: string;
  };
}

export function headerBrand(
  presentation: Record<string, any> | undefined
): HeaderBrand {
  const resolved = presentation?.brand?.resolved;
  const logo = brandMediaForDisplay(resolved?.media?.['public-logo'], {
    width: 40,
    density: 3
  });
  return {
    name: resolved?.organization?.name ?? siteDefinition.name,
    logo: logo?.path
      ? {
          path: logo.path,
          width: logo.width ?? siteDefinition.organization.logo.width,
          height: logo.height ?? siteDefinition.organization.logo.height,
          alt: logo.decorative ? '' : (logo.alt ?? '')
        }
      : undefined
  };
}
