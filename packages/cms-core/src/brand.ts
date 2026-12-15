import type { SiteDefinition } from './site-definition';

export const BRAND_MEDIA_ROLES = [
  'public-logo',
  'admin-logo',
  'organization-logo',
  'dark-logo',
  'default-social-image'
] as const;

export type BrandMediaRole = (typeof BRAND_MEDIA_ROLES)[number];

export interface BrandMediaRoleDefinition {
  readonly id: BrandMediaRole;
  readonly label: string;
  readonly description: string;
  readonly optional: boolean;
  readonly acceptedMimeTypes: readonly string[];
  readonly minimumWidth?: number;
  readonly minimumHeight?: number;
  readonly preserveAlpha: boolean;
  readonly localizedAlt: boolean;
  readonly decorativeAllowed: boolean;
  readonly derivativeKind?: string;
}

export interface BrandProfileDefinition {
  readonly schemaVersion: 1;
  readonly roles: readonly BrandMediaRoleDefinition[];
  readonly editableOrganizationFields: readonly (
    'name' | 'countryCode' | 'contactType'
  )[];
}

export interface BrandMediaValue {
  readonly mediaId: string;
  readonly decorative: boolean;
  readonly alt: Readonly<Record<string, string>>;
}

export interface BrandProfilePayload {
  readonly schemaVersion: 1;
  readonly organization: {
    readonly name: string;
    readonly countryCode: string;
    readonly contactType: string;
  };
  readonly media: Partial<Readonly<Record<BrandMediaRole, BrandMediaValue>>>;
}

export interface ResolvedBrandMedia {
  readonly role: BrandMediaRole;
  readonly path: string;
  readonly mediaId?: string;
  readonly candidates?: readonly BrandMediaCandidate[];
  readonly width?: number;
  readonly height?: number;
  readonly alt: string;
  readonly decorative: boolean;
  readonly fallback: boolean;
}

export interface BrandMediaCandidate {
  readonly path: string;
  readonly width: number;
  readonly height: number;
}

function isSafeBrandMediaCandidatePath(path: string): boolean {
  if (
    !path.startsWith('/media/') ||
    /[?#\\\s]/u.test(path) ||
    /%(?:2e|2f|5c|25)/iu.test(path) ||
    Array.from(path).some((character) => {
      const codePoint = character.codePointAt(0);
      return (
        codePoint !== undefined && (codePoint < 0x20 || codePoint === 0x7f)
      );
    })
  ) {
    return false;
  }
  const segments = path.slice('/media/'.length).split('/');
  return segments.every(
    (segment) => segment.length > 0 && segment !== '.' && segment !== '..'
  );
}

/**
 * Selects a recorded public media variant for the requested display width.
 * Invalid options or an absent usable candidate list leave the input untouched.
 */
export function brandMediaForDisplay(
  media: ResolvedBrandMedia | undefined,
  options: { width: number; density?: number }
): ResolvedBrandMedia | undefined {
  if (!media || !options || typeof options !== 'object') return media;

  const density = options.density === undefined ? 2 : options.density;
  if (
    typeof options.width !== 'number' ||
    !Number.isFinite(options.width) ||
    options.width <= 0 ||
    typeof density !== 'number' ||
    !Number.isFinite(density) ||
    density <= 0
  ) {
    return media;
  }

  if (!Array.isArray(media.candidates)) return media;
  const candidates = media.candidates.flatMap((candidate) => {
    if (!candidate || typeof candidate !== 'object') return [];
    const { path, width, height } = candidate as BrandMediaCandidate;
    if (
      typeof path !== 'string' ||
      !isSafeBrandMediaCandidatePath(path) ||
      !Number.isSafeInteger(width) ||
      width <= 0 ||
      !Number.isSafeInteger(height) ||
      height <= 0
    ) {
      return [];
    }
    return [{ path, width, height }];
  });
  if (!candidates.length) return media;

  candidates.sort((first, second) => {
    if (first.width !== second.width) return first.width - second.width;
    if (first.height !== second.height) return first.height - second.height;
    return first.path < second.path ? -1 : first.path > second.path ? 1 : 0;
  });

  const requiredWidth = Math.ceil(options.width * density);
  const selected =
    candidates.find((candidate) => candidate.width >= requiredWidth) ??
    candidates[candidates.length - 1];

  return {
    ...media,
    path: selected.path,
    width: selected.width,
    height: selected.height,
    candidates
  };
}

export interface ResolvedBrandProfile {
  readonly organization: BrandProfilePayload['organization'];
  readonly media: Partial<Readonly<Record<BrandMediaRole, ResolvedBrandMedia>>>;
}

export interface BrandProfileValidationIssue {
  readonly severity: 'error' | 'warning';
  readonly path: string;
  readonly code: string;
  readonly message: string;
  /** Values for the translated message's `{name}` placeholders. */
  readonly params?: Readonly<Record<string, string | number>>;
}

export const RASTER_BRAND_IMAGE_MIME_TYPES = Object.freeze([
  'image/png',
  'image/webp',
  'image/avif',
  'image/jpeg'
]);

export const BRAND_LOGO_MIME_TYPES = Object.freeze([
  ...RASTER_BRAND_IMAGE_MIME_TYPES,
  'image/svg+xml'
]);

const defaultRoles = Object.freeze([
  {
    id: 'public-logo',
    label: 'Public logo',
    description: 'The primary logo shown on the public website.',
    optional: false,
    acceptedMimeTypes: BRAND_LOGO_MIME_TYPES,
    minimumWidth: 64,
    minimumHeight: 32,
    preserveAlpha: true,
    localizedAlt: true,
    decorativeAllowed: true,
    derivativeKind: 'logo'
  },
  {
    id: 'admin-logo',
    label: 'Administration logo',
    description: 'The compact logo shown in the editor.',
    optional: true,
    acceptedMimeTypes: BRAND_LOGO_MIME_TYPES,
    minimumWidth: 32,
    minimumHeight: 32,
    preserveAlpha: true,
    localizedAlt: true,
    decorativeAllowed: true,
    derivativeKind: 'logo'
  },
  {
    id: 'organization-logo',
    label: 'Organisation logo',
    description:
      'The organisation identity used in search results and formal presentation.',
    optional: true,
    acceptedMimeTypes: BRAND_LOGO_MIME_TYPES,
    minimumWidth: 64,
    minimumHeight: 32,
    preserveAlpha: true,
    localizedAlt: true,
    decorativeAllowed: false,
    derivativeKind: 'logo'
  },
  {
    id: 'dark-logo',
    label: 'Dark-background logo',
    description: 'An optional logo variant intended for dark backgrounds.',
    optional: true,
    acceptedMimeTypes: BRAND_LOGO_MIME_TYPES,
    minimumWidth: 64,
    minimumHeight: 32,
    preserveAlpha: true,
    localizedAlt: true,
    decorativeAllowed: true,
    derivativeKind: 'logo'
  },
  {
    id: 'default-social-image',
    label: 'Default sharing image',
    description:
      'The fallback sharing image when a page has no dedicated image.',
    optional: true,
    acceptedMimeTypes: RASTER_BRAND_IMAGE_MIME_TYPES,
    minimumWidth: 600,
    minimumHeight: 315,
    preserveAlpha: false,
    localizedAlt: true,
    decorativeAllowed: false,
    derivativeKind: 'responsive'
  }
] as const satisfies readonly BrandMediaRoleDefinition[]);

export const defaultBrandProfileDefinition: BrandProfileDefinition =
  Object.freeze({
    schemaVersion: 1,
    roles: defaultRoles,
    editableOrganizationFields: Object.freeze([
      'name',
      'countryCode',
      'contactType'
    ] as const)
  });

export function siteBrandProfileDefinition(
  site: SiteDefinition
): BrandProfileDefinition {
  return site.brand ?? defaultBrandProfileDefinition;
}

export function fallbackBrandProfile(
  site: SiteDefinition
): BrandProfilePayload {
  return {
    schemaVersion: 1,
    organization: {
      name: site.organization.name,
      countryCode: site.organization.countryCode,
      contactType: site.organization.contactType
    },
    media: {}
  };
}

export function normalizeBrandProfilePayload(
  definition: BrandProfileDefinition,
  site: SiteDefinition,
  input?: BrandProfilePayload
): BrandProfilePayload {
  const fallback = fallbackBrandProfile(site);
  const candidate =
    input && typeof input === 'object'
      ? (input as Partial<BrandProfilePayload>)
      : undefined;
  const organization = candidate?.organization;
  const media =
    candidate?.media && typeof candidate.media === 'object'
      ? candidate.media
      : {};
  return {
    schemaVersion: 1,
    organization: {
      name:
        typeof organization?.name === 'string'
          ? organization.name
          : fallback.organization.name,
      countryCode:
        typeof organization?.countryCode === 'string'
          ? organization.countryCode
          : fallback.organization.countryCode,
      contactType:
        typeof organization?.contactType === 'string'
          ? organization.contactType
          : fallback.organization.contactType
    },
    media: Object.fromEntries(
      definition.roles.flatMap((role) => {
        const value = media[role.id];
        if (
          !value ||
          typeof value !== 'object' ||
          typeof value.mediaId !== 'string'
        ) {
          return [];
        }
        const alt = value.alt && typeof value.alt === 'object' ? value.alt : {};
        return [
          [
            role.id,
            {
              mediaId: value.mediaId,
              decorative:
                typeof value.decorative === 'boolean'
                  ? value.decorative
                  : false,
              alt: Object.fromEntries(
                site.localization.locales.map((locale) => [
                  locale.code,
                  typeof alt[locale.code] === 'string' ? alt[locale.code] : ''
                ])
              )
            }
          ]
        ];
      })
    )
  };
}

export function validateBrandProfileDefinition(
  definition: BrandProfileDefinition
) {
  if (definition.schemaVersion !== 1) {
    throw new Error('Brand profile definitions must use schema version 1.');
  }
  if (!definition.roles.length) {
    throw new Error('A brand profile must expose at least one media role.');
  }
  const roles = new Set<BrandMediaRole>();
  for (const role of definition.roles) {
    if (!BRAND_MEDIA_ROLES.includes(role.id)) {
      throw new Error(`Unknown brand media role "${role.id}".`);
    }
    if (roles.has(role.id)) {
      throw new Error(`Brand media role "${role.id}" is declared twice.`);
    }
    if (!role.label.trim() || !role.description.trim()) {
      throw new Error(`Brand media role "${role.id}" needs guidance.`);
    }
    if (
      !role.acceptedMimeTypes.length ||
      role.acceptedMimeTypes.some(
        (mimeType) => !/^image\/[a-z0-9.+-]+$/.test(mimeType)
      )
    ) {
      throw new Error(
        `Brand media role "${role.id}" must declare supported image MIME types.`
      );
    }
    if (
      role.id === 'default-social-image' &&
      role.acceptedMimeTypes.includes('image/svg+xml')
    ) {
      throw new Error(
        'The default social image must remain raster for reliable preview-card delivery.'
      );
    }
    for (const dimension of [role.minimumWidth, role.minimumHeight]) {
      if (
        dimension !== undefined &&
        (!Number.isInteger(dimension) || dimension < 1)
      ) {
        throw new Error(
          `Brand media role "${role.id}" dimensions must be positive integers.`
        );
      }
    }
    roles.add(role.id);
  }
  if (
    definition.editableOrganizationFields.some(
      (field, index, fields) =>
        !['name', 'countryCode', 'contactType'].includes(field) ||
        fields.indexOf(field) !== index
    )
  ) {
    throw new Error(
      'Brand organization fields must be unique supported identifiers.'
    );
  }
}

export function validateBrandMediaAsset(
  role: BrandMediaRoleDefinition,
  asset: {
    readonly mimeType: string;
    readonly width?: number | null;
    readonly height?: number | null;
  }
): BrandProfileValidationIssue[] {
  if (!role.acceptedMimeTypes.includes(asset.mimeType)) {
    return [
      {
        severity: 'error',
        path: `media.${role.id}.mediaId`,
        code: 'unsupported_media_type',
        message: `${role.label} does not accept ${asset.mimeType}.`,
        params: { mimeType: asset.mimeType }
      }
    ];
  }
  if (asset.mimeType === 'image/svg+xml') return [];
  if (
    (role.minimumWidth && (!asset.width || asset.width < role.minimumWidth)) ||
    (role.minimumHeight && (!asset.height || asset.height < role.minimumHeight))
  ) {
    return [
      {
        severity: 'error',
        path: `media.${role.id}.mediaId`,
        code: 'media_too_small',
        message: `${role.label} must be at least ${role.minimumWidth ?? 1} × ${role.minimumHeight ?? 1} pixels.`,
        params: {
          width: role.minimumWidth ?? 1,
          height: role.minimumHeight ?? 1
        }
      }
    ];
  }
  return [];
}

export function validateBrandProfilePayload(
  definition: BrandProfileDefinition,
  site: SiteDefinition,
  input: BrandProfilePayload
) {
  const issues: BrandProfileValidationIssue[] = [];
  const candidate =
    input && typeof input === 'object'
      ? (input as Partial<BrandProfilePayload>)
      : undefined;
  const mediaValues =
    candidate?.media && typeof candidate.media === 'object'
      ? candidate.media
      : {};
  if (candidate?.schemaVersion !== definition.schemaVersion) {
    issues.push({
      severity: 'error',
      path: 'schemaVersion',
      code: 'unsupported_schema',
      message: `Brand values must use schema version ${definition.schemaVersion}.`
    });
  }
  const organization = candidate?.organization;
  if (
    typeof organization?.name !== 'string' ||
    !organization.name.trim() ||
    organization.name.length > 160 ||
    /[<>]/.test(organization.name)
  ) {
    issues.push({
      severity: 'error',
      path: 'organization.name',
      code: 'invalid_organization_name',
      message: 'Organization name must be plain text of at most 160 characters.'
    });
  }
  if (
    typeof organization?.countryCode !== 'string' ||
    !/^[A-Z]{2}$/.test(organization.countryCode)
  ) {
    issues.push({
      severity: 'error',
      path: 'organization.countryCode',
      code: 'invalid_country_code',
      message: 'Country code must be ISO 3166-1 alpha-2.'
    });
  }
  if (
    typeof organization?.contactType !== 'string' ||
    !organization.contactType.trim() ||
    organization.contactType.length > 120 ||
    /[<>]/.test(organization.contactType)
  ) {
    issues.push({
      severity: 'error',
      path: 'organization.contactType',
      code: 'invalid_contact_type',
      message: 'Contact type must be plain text of at most 120 characters.'
    });
  }
  const roleDefinitions = new Map(
    definition.roles.map((role) => [role.id, role])
  );
  const localeCodes = new Set(
    site.localization.locales.map((locale) => locale.code)
  );
  for (const [roleId, media] of Object.entries(mediaValues)) {
    const role = roleDefinitions.get(roleId as BrandMediaRole);
    if (!role) {
      issues.push({
        severity: 'error',
        path: `media.${roleId}`,
        code: 'unknown_media_role',
        message: `Brand media role "${roleId}" is not declared by this implementation.`,
        params: { label: roleId }
      });
      continue;
    }
    if (
      typeof media?.mediaId !== 'string' ||
      !media.mediaId.trim() ||
      media.mediaId.length > 36
    ) {
      issues.push({
        severity: 'error',
        path: `media.${roleId}.mediaId`,
        code: 'invalid_media_id',
        message: `${role.label} must reference a media-library asset.`,
        params: { label: role.label }
      });
    }
    if (typeof media?.decorative !== 'boolean') {
      issues.push({
        severity: 'error',
        path: `media.${roleId}.decorative`,
        code: 'invalid_decorative_state',
        message: `${role.label} must declare whether it is decorative.`,
        params: { label: role.label }
      });
    } else if (media.decorative && !role.decorativeAllowed) {
      issues.push({
        severity: 'error',
        path: `media.${roleId}.decorative`,
        code: 'decorative_not_allowed',
        message: `${role.label} requires meaningful alternative text.`,
        params: { label: role.label }
      });
    }
    for (const locale of localeCodes) {
      const alt = media?.alt?.[locale];
      if (
        typeof alt !== 'string' ||
        alt.length > 500 ||
        /[<>]/.test(alt) ||
        (!media.decorative && role.localizedAlt && !alt.trim())
      ) {
        issues.push({
          severity: 'error',
          path: `media.${roleId}.alt.${locale}`,
          code: 'invalid_alternative_text',
          message: media.decorative
            ? 'Decorative alternative text must be empty plain text.'
            : `${role.label} needs plain-text alternative text for ${locale}.`
        });
      } else if (media.decorative && alt) {
        issues.push({
          severity: 'error',
          path: `media.${roleId}.alt.${locale}`,
          code: 'decorative_alt_not_empty',
          message: 'Decorative media must use empty alternative text.'
        });
      }
    }
    for (const locale of Object.keys(media?.alt ?? {})) {
      if (!localeCodes.has(locale)) {
        issues.push({
          severity: 'error',
          path: `media.${roleId}.alt.${locale}`,
          code: 'unknown_locale',
          message: 'Brand alternative text may use only configured locales.'
        });
      }
    }
  }
  for (const role of definition.roles) {
    if (!role.optional && !mediaValues[role.id]) {
      issues.push({
        severity: 'warning',
        path: `media.${role.id}`,
        code: 'using_static_fallback',
        message: `${role.label} is using the immutable site-definition fallback.`,
        params: { label: role.label }
      });
    }
  }
  return {
    valid: !issues.some((issue) => issue.severity === 'error'),
    issues
  };
}
