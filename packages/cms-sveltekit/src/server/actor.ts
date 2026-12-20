export type SiteActor = {
  userId: string;
  isAdmin: boolean;
  /** Publish capability; omitted legacy actors mean "same as isAdmin". */
  canPublish?: boolean;
  ipAddress: string;
  apiKeyId?: string;
  surface: 'admin' | 'rest' | 'mcp';
  /** Set when the caller stated the operator authorised this exact action. */
  operatorAttested?: true;
};
