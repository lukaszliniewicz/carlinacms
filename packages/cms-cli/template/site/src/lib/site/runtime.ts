import type { ApplicationModuleRuntime } from '@carlinacms/core/application-runtime';

export const siteRuntime = {
  moduleId: '__SITE_ID__',
  async publicPaths() {
    return ['/en', '/pl'];
  }
} satisfies ApplicationModuleRuntime;
