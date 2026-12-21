<script lang="ts">
  import { cmsPath } from '../../kit-compat';
  import { authClient } from '@carlinacms/sveltekit/auth-client';
  import type { AdminNavigationItem } from '@carlinacms/sveltekit/admin/profile';
  import {
    ArrowLeft,
    Badge,
    CalendarDays,
    Library,
    FileText,
    Images,
    KeyRound,
    Languages,
    LayoutDashboard,
    LogOut,
    Menu,
    Newspaper,
    Palette,
    PanelLeftClose,
    PanelLeftOpen,
    Route,
    ShieldCheck,
    Search,
    Users,
    Waypoints,
    X
  } from '@lucide/svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { onMount } from 'svelte';
  import ThemeToggle from '../ThemeToggle.svelte';
  import InterfaceLanguageMenu from './InterfaceLanguageMenu.svelte';
  import { adminNavigationKeys, adminShellText } from './admin-shell.text';
  import {
    useInterfaceFormat,
    useInterfaceText
  } from '../../i18n/use-interface-text.svelte';
  import { adminSidebarBootstrapScript } from '@carlinacms/sveltekit/admin/theme';

  const {
    user,
    isAdmin,
    canPublish,
    navigation,
    moduleNavigation = [],
    brand,
    themeStorageKey,
    children
  }: {
    user: any;
    isAdmin: boolean;
    /** Publishers and administrators. Defaults to `isAdmin`. */
    canPublish?: boolean;
    navigation?: AdminNavigationItem[];
    moduleNavigation?: AdminNavigationItem[];
    brand?: {
      name: string;
      editorName?: string;
      logo?: { path: string; width: number; height: number };
      storageKey?: string;
    };
    themeStorageKey?: string;
    children: import('svelte').Snippet;
  } = $props();

  const legacyNavigation: AdminNavigationItem[] = [
    {
      id: 'legacy.dashboard',
      label: 'Dashboard',
      href: '/admin',
      icon: 'dashboard',
      role: 'editor'
    },
    {
      id: 'legacy.frontpage',
      label: 'Frontpage',
      href: '/admin/frontpage',
      icon: 'dashboard',
      role: 'editor'
    },
    {
      id: 'legacy.pages',
      label: 'Pages',
      href: '/admin/pages',
      icon: 'pages',
      role: 'editor'
    },
    {
      id: 'legacy.media',
      label: 'Media',
      href: '/admin/media',
      icon: 'media',
      role: 'editor'
    },
    {
      id: 'legacy.redirects',
      label: 'Redirects',
      href: '/admin/redirects',
      icon: 'redirects',
      role: 'admin'
    },
    {
      id: 'legacy.users',
      label: 'Users & invitations',
      href: '/admin/users',
      icon: 'users',
      role: 'admin'
    },
    {
      id: 'legacy.agent-access',
      label: 'Agent access',
      href: '/admin/api-keys',
      icon: 'agent-access',
      role: 'admin'
    }
  ];
  const t = useInterfaceText(adminShellText);
  const format = useInterfaceFormat();
  const itemLabel = (item: AdminNavigationItem) => {
    const key =
      adminNavigationKeys[item.id as keyof typeof adminNavigationKeys];
    return key ? t(key) : (item.labels?.[format.language] ?? item.label);
  };
  const visibleNavigation = $derived(
    [...(navigation ?? legacyNavigation), ...moduleNavigation].filter(
      (item) =>
        item.role === 'editor' ||
        isAdmin ||
        (item.role === 'publisher' && (canPublish ?? false))
    )
  );
  const itemIcon = (icon?: string) =>
    icon === 'dashboard'
      ? LayoutDashboard
      : icon === 'media'
        ? Images
        : icon === 'brand'
          ? Badge
          : icon === 'theme'
            ? Palette
            : icon === 'seo'
              ? Search
              : icon === 'navigation'
                ? Waypoints
                : icon === 'languages'
                  ? Languages
                  : icon === 'redirects'
                    ? Route
                    : icon === 'users'
                      ? Users
                      : icon === 'agent-access'
                        ? KeyRound
                        : icon === 'security'
                          ? ShieldCheck
                          : icon === 'newspaper'
                            ? Newspaper
                            : icon === 'calendar'
                              ? CalendarDays
                              : icon === 'collection'
                                ? Library
                                : FileText;
  let open = $state(false);
  let collapsed = $state(false);
  const storageKey = $derived(
    brand?.storageKey ?? 'cms-admin-sidebar-collapsed'
  );
  const sidebarBootstrapScript = $derived(
    adminSidebarBootstrapScript(storageKey)
  );
  onMount(() => {
    try {
      collapsed = localStorage.getItem(storageKey) === 'true';
    } catch {
      // Storage can be unavailable in hardened browser contexts.
    }
    document.documentElement.dataset.cmsAdminSidebar = collapsed
      ? 'collapsed'
      : 'expanded';
  });
  const setCollapsed = (next: boolean) => {
    collapsed = next;
    try {
      localStorage.setItem(storageKey, String(collapsed));
    } catch {
      // The control still works for this page view.
    }
    document.documentElement.dataset.cmsAdminSidebar = collapsed
      ? 'collapsed'
      : 'expanded';
  };
  const closeMobileNavigation = () => {
    open = false;
  };
  const itemIsCurrent = (href: string) => {
    const itemPath = href.split(/[?#]/u, 1)[0]?.replace(/\/$/u, '') || '/';
    const currentPath = page.url.pathname.replace(/\/$/u, '') || '/';
    return (
      currentPath === itemPath ||
      (itemPath !== '/admin' && currentPath.startsWith(`${itemPath}/`))
    );
  };
  const signOut = async () => {
    await authClient.signOut();
    await goto(cmsPath('/admin/login'));
  };
</script>

<svelte:head>
  <!-- eslint-disable-next-line svelte/no-at-html-tags -- Engine-generated bootstrap script escapes its storage key. -->
  {@html `<script id="carlinacms-admin-sidebar-preference">${sidebarBootstrapScript}</${'script'}>`}
</svelte:head>

<div class="admin-frame" lang={format.language}>
  <header class="admin-topbar">
    <div class="admin-brand-group">
      <a href={cmsPath('/admin')} class="admin-brand">
        {#if brand?.logo}
          <img
            src={brand.logo.path}
            alt=""
            width={brand.logo.width}
            height={brand.logo.height}
          />
        {/if}
        <span>
          {brand?.editorName ??
            t('editorName', { site: brand?.name ?? 'CarlinaCMS' })}
        </span>
      </a>
      <button
        class="sidebar-collapse-button"
        type="button"
        onclick={() => setCollapsed(!collapsed)}
        aria-expanded={!collapsed}
        aria-controls="admin-navigation"
        title={collapsed ? t('expandMenu') : t('collapseMenu')}
      >
        {#if collapsed}<PanelLeftOpen
            aria-hidden="true"
          />{:else}<PanelLeftClose aria-hidden="true" />{/if}
        <span class="visually-hidden">
          {collapsed ? t('expandMenu') : t('collapseMenu')}
        </span>
      </button>
    </div>
    <div>
      <span class="admin-user">{user?.name}</span>
      <InterfaceLanguageMenu />
      {#if themeStorageKey}
        <ThemeToggle
          storageKey={themeStorageKey}
          labels={{
            system: t('themeFromSystem'),
            light: t('themeLight'),
            dark: t('themeDark')
          }}
          titles={{
            system: t('themeFromSystemTitle'),
            light: t('themeLightTitle'),
            dark: t('themeDarkTitle')
          }}
        />
      {/if}
      <button
        class="icon-button"
        type="button"
        onclick={() => (open = !open)}
        aria-expanded={open}
        aria-controls="admin-navigation"
      >
        <span class="visually-hidden">{t('toggleMenu')}</span>
        {#if open}<X aria-hidden="true" />{:else}<Menu
            aria-hidden="true"
          />{/if}
      </button>
    </div>
  </header>
  <aside id="admin-navigation" class={['admin-sidebar', { open, collapsed }]}>
    <nav aria-label={t('editorMenu')}>
      <ul>
        {#each visibleNavigation as item (item.id)}
          {const ItemIcon = $derived(itemIcon(item.icon))}
          <li>
            <!-- eslint-disable svelte/no-navigation-without-resolve -- Internal destinations use cmsPath(); configured external destinations are preserved. -->
            <a
              href={item.href.startsWith('/') && !item.href.startsWith('//')
                ? cmsPath(item.href as `/${string}`)
                : item.href}
              onclick={closeMobileNavigation}
              title={collapsed ? itemLabel(item) : undefined}
              aria-current={itemIsCurrent(item.href) ? 'page' : undefined}
            >
              <ItemIcon aria-hidden="true" />
              <span>{itemLabel(item)}</span>
            </a>
            <!-- eslint-enable svelte/no-navigation-without-resolve -->
          </li>
        {/each}
      </ul>
    </nav>
    <div class="admin-sidebar-footer">
      <a
        class="admin-site-link"
        href={cmsPath('/')}
        data-sveltekit-reload
        title={collapsed ? t('backToWebsite') : undefined}
      >
        <ArrowLeft aria-hidden="true" />
        <span>{t('backToWebsite')}</span>
      </a>
      <button
        class="admin-signout"
        type="button"
        onclick={signOut}
        title={collapsed ? t('signOut') : undefined}
      >
        <LogOut aria-hidden="true" />
        <span>{t('signOut')}</span>
      </button>
    </div>
  </aside>
  <main
    id="main-content"
    class={['admin-main', { 'sidebar-collapsed': collapsed }]}
  >
    {@render children()}
  </main>
</div>
