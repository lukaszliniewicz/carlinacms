import type { Auth } from './auth';

let activeAuth: Auth | undefined;

export function configureCmsAuth(auth: Auth): Auth {
  if (activeAuth && activeAuth !== auth) {
    throw new Error('CMS authentication is already configured.');
  }
  activeAuth = auth;
  return auth;
}

export function getConfiguredCmsAuth(): Auth {
  if (!activeAuth) {
    throw new Error(
      'CMS authentication is not configured. Import the site auth composition before handling authenticated requests.'
    );
  }
  return activeAuth;
}
