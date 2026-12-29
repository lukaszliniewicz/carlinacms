import { and, eq } from 'drizzle-orm';
import { db } from '@carlinacms/sveltekit/server/db';
import { oauthConsent } from '@carlinacms/sveltekit/server/db/auth-schema.generated';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';

/** The scopes an OAuth row records, stored as a JSON array. */
export function storedScopeList(value: unknown): string[] {
  const parsed: unknown =
    typeof value === 'string' && value.trim().startsWith('[')
      ? fromJsonColumn<unknown>(value)
      : value;
  if (Array.isArray(parsed))
    return parsed.filter((scope): scope is string => typeof scope === 'string');
  return typeof parsed === 'string' ? parsed.split(/\s+/).filter(Boolean) : [];
}

/** What this person has already granted the client; undefined when nothing. */
export async function readGrantedOAuthScopes(
  clientId: string,
  userId: string
): Promise<readonly string[] | undefined> {
  if (!db) return undefined;
  const [consent] = await db
    .select({ scopes: oauthConsent.scopes })
    .from(oauthConsent)
    .where(
      and(eq(oauthConsent.clientId, clientId), eq(oauthConsent.userId, userId))
    )
    .limit(1);
  return consent ? storedScopeList(consent.scopes) : undefined;
}
