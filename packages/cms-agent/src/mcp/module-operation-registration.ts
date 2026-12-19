/**
 * Protocol-facing bindings for optional/site modules. Keeping this boundary
 * separate means the MCP assembly depends on one module adapter rather than
 * every domain service. These operations will migrate to executable registry
 * entries module by module after the page workflow establishes the contract.
 */
export {
  listApiMedia,
  updateApiMedia,
  uploadApiMedia
} from '@carlinacms/sveltekit/server/api/agent-operations';
export {
  createNavigationItem,
  deleteNavigationItem,
  listNavigation,
  reorderNavigation,
  updateNavigationItem
} from '@carlinacms/sveltekit/server/navigation-service';
export {
  createRedirect,
  deleteRedirect,
  listRedirects,
  updateRedirect
} from '@carlinacms/sveltekit/server/redirect-service';
export {
  createLocale,
  getLocaleMessages,
  listLocaleAdministration,
  setPrimaryLocale,
  updateLocale,
  updateLocaleMessages
} from '@carlinacms/sveltekit/server/locale-admin-service';
export {
  listUsers,
  updateUserAccess
} from '@carlinacms/sveltekit/server/user-admin-service';
export {
  deleteMediaAsset,
  getMediaAsset
} from '@carlinacms/sveltekit/server/media-admin-service';
export { importOpenverseMedia } from '@carlinacms/sveltekit/server/openverse-media-service';
export {
  OpenverseApiError,
  searchOpenverseImages
} from '@carlinacms/sveltekit/server/openverse';
export {
  auditContentLinks,
  getMaintenanceStatus,
  listAuditEvents,
  listFailedJobs,
  retryFailedJob
} from '@carlinacms/sveltekit/server/maintenance-service';
export {
  getCoreSiteOverview,
  updateCoreSiteConfiguration
} from '@carlinacms/sveltekit/server/site-configuration-service';
