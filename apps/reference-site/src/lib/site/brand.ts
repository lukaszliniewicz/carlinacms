import { northstarSiteDefinition } from './definition';

/** The brand the header shows: the stored profile, else the site definition. */
export function siteBrand(data: Record<string, any>) {
  const publicLogo = data.presentation?.brand?.resolved?.media?.['public-logo'];
  const fallback = northstarSiteDefinition.organization.logo;
  return {
    name:
      data.presentation?.brand?.resolved?.organization?.name ??
      northstarSiteDefinition.name,
    logo: {
      path: publicLogo?.path ?? fallback.path,
      width: publicLogo?.width ?? fallback.width,
      height: publicLogo?.height ?? fallback.height,
      alt: publicLogo?.alt ?? '',
      decorative: publicLogo?.decorative ?? true
    }
  };
}
