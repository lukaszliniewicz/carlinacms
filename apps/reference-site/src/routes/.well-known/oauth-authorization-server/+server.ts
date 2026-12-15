import type { RequestHandler } from './$types';
import { createAuthorizationServerMetadataHandler } from '@carlinacms/sveltekit/server/discovery';
import { auth } from '$lib/site/server/auth';

const metadata = createAuthorizationServerMetadataHandler(auth);

export const GET: RequestHandler = ({ request }) => metadata(request);
