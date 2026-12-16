/** Ids of the screens the engine packages mount. */
export const engineAdminScreenIds = {
  dashboard: 'admin.dashboard',
  pages: 'admin.pages',
  pageEditor: 'admin.page-editor',
  collection: 'admin.collection',
  collectionRecord: 'admin.collection-record',
  revisions: 'admin.revisions',
  media: 'admin.media',
  brand: 'admin.brand',
  theme: 'admin.theme',
  seo: 'admin.seo',
  navigation: 'admin.navigation',
  redirects: 'admin.redirects',
  users: 'admin.users',
  agentAccess: 'admin.agent-access',
  security: 'admin.security',
  oauthConsent: 'admin.oauth-consent',
  login: 'admin.login',
  twoFactor: 'admin.two-factor',
  forgotPassword: 'admin.forgot-password',
  resetPassword: 'admin.reset-password',
  changePassword: 'admin.change-password'
} as const;
