import type { LayoutServerLoad } from './$types';
import { loadAdminProfileLayout } from '@carlinacms/sveltekit/server/admin/profile';
import { applicationRuntime } from '#lib/site/server/application-runtime.ts';

export const load: LayoutServerLoad = async (event) =>
  loadAdminProfileLayout(event, { runtime: applicationRuntime });
