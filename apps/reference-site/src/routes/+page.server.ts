import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import { preferredLocale } from '@carlinacms/sveltekit/server/locale';
import '#lib/site/application.ts';

export const load: PageServerLoad = async ({ request, cookies }) => {
  const locale = preferredLocale(
    cookies.get('northstar_locale'),
    request.headers.get('accept-language')
  );
  redirect(307, `/${locale}`);
};
