export type AdminCapability =
  | 'dashboard'
  | 'pages'
  | 'media'
  | 'brand'
  | 'theme'
  | 'seo'
  | 'navigation'
  | 'languages'
  | 'redirects'
  | 'users'
  | 'agent-access'
  | 'security';

export interface AdminNavigationItem {
  readonly id: string;
  readonly label: string;
  /** The label in other interface languages, by code; `label` is the English. */
  readonly labels?: Readonly<Record<string, string>>;
  readonly href: string;
  readonly icon?: string;
  readonly role: 'editor' | 'publisher' | 'admin';
}

const defaultItems: Readonly<Record<AdminCapability, AdminNavigationItem>> =
  Object.freeze({
    dashboard: {
      id: 'core.dashboard',
      label: 'Dashboard',
      href: '/admin',
      icon: 'dashboard',
      role: 'editor'
    },
    pages: {
      id: 'core.pages',
      label: 'Pages',
      href: '/admin/pages',
      icon: 'pages',
      role: 'editor'
    },
    media: {
      id: 'core.media',
      label: 'Media',
      href: '/admin/media',
      icon: 'media',
      role: 'editor'
    },
    brand: {
      id: 'core.brand',
      label: 'Brand',
      href: '/admin/brand',
      icon: 'brand',
      role: 'admin'
    },
    theme: {
      id: 'core.theme',
      label: 'Theme',
      href: '/admin/theme',
      icon: 'theme',
      role: 'admin'
    },
    seo: {
      id: 'core.seo',
      label: 'Site SEO',
      href: '/admin/seo',
      icon: 'seo',
      role: 'admin'
    },
    navigation: {
      id: 'core.navigation',
      label: 'Navigation',
      href: '/admin/navigation',
      icon: 'navigation',
      role: 'admin'
    },
    languages: {
      id: 'core.languages',
      label: 'Languages',
      href: '/admin/languages',
      icon: 'languages',
      role: 'admin'
    },
    redirects: {
      id: 'core.redirects',
      label: 'Redirects',
      href: '/admin/redirects',
      icon: 'redirects',
      role: 'admin'
    },
    users: {
      id: 'core.users',
      label: 'Users & invitations',
      href: '/admin/users',
      icon: 'users',
      role: 'admin'
    },
    'agent-access': {
      id: 'core.agent-access',
      label: 'Agent access',
      href: '/admin/api-keys',
      icon: 'agent-access',
      role: 'admin'
    },
    security: {
      id: 'core.security',
      label: 'Account security',
      href: '/admin/security',
      icon: 'security',
      role: 'editor'
    }
  });

export const defaultAdminCapabilities = Object.freeze([
  'dashboard',
  'pages',
  'media',
  'brand',
  'theme',
  'seo',
  'navigation',
  'languages',
  'redirects',
  'users',
  'agent-access',
  'security'
] as const satisfies readonly AdminCapability[]);

export function createAdminNavigation(
  capabilities: readonly AdminCapability[] = defaultAdminCapabilities
): AdminNavigationItem[] {
  const unique = new Set<AdminCapability>();
  return capabilities.flatMap((capability) => {
    if (unique.has(capability)) return [];
    unique.add(capability);
    return [defaultItems[capability]];
  });
}
