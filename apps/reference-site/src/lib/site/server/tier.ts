import manifest from '../../../../package.json' with { type: 'json' };

/**
 * `"carlinacms": { "tier": "static" }` in package.json: the public routes are
 * prerendered into plain files and nothing runs on a server. See
 * docs/static-hosting.md.
 */
export const staticTier =
  (manifest as { carlinacms?: { tier?: string } }).carlinacms?.tier ===
  'static';
