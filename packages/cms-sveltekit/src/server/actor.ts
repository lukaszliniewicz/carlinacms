export type SiteActor = {
  userId: string;
  isAdmin: boolean;
  /** Publish capability; omitted legacy actors mean "same as isAdmin". */
  canPublish?: boolean;
  ipAddress: string;
  apiKeyId?: string;
  surface: 'admin' | 'rest' | 'mcp';
};
