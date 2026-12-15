import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { preferredLocale } from '@carlinacms/sveltekit/server/locale';
import '$lib/site/application';

export const load: PageServerLoad = async ({ request, cookies }) => {
  const locale = preferredLocale(
    cookies.get('__SITE_ID___locale'),
    request.headers.get('accept-language')
  );
  redirect(307, `/${locale}`);
};
