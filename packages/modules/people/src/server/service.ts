import { inArray } from 'drizzle-orm';
import type { PersonRecord } from '../types';
import { db } from '@carlinacms/sveltekit/server/db';
import { mediaAssets } from '@carlinacms/sveltekit/server/db/schema/core';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import {
  createLocalizedRecordStore,
  type LocalizedRecordActor,
  type LocalizedRecordMediaAsset,
  type LocalizedRecordResult
} from '@carlinacms/sveltekit/server/records';
import { sanitizeRichText } from '@carlinacms/sveltekit/server/content/sanitize';
import { resolveResponsiveImageSource } from '@carlinacms/sveltekit/server/responsive-media';
import { invalidateServerCache } from '@carlinacms/sveltekit/server/server-cache';
import {
  teamMemberGroups,
  teamMemberPublications,
  teamMembers
} from './db-schema';
import {
  teamTranslationReviewGuidance,
  teamTranslationSourceHash,
  teamTranslationSourceSnapshot,
  type TeamTranslationSourceSnapshot
} from './translation';

export type TeamActor = LocalizedRecordActor;

type TeamResult<T> = LocalizedRecordResult<T>;

const text = (value: unknown, limit: number) =>
  String(value ?? '')
    .normalize('NFC')
    .trim()
    .slice(0, limit);
const legacyAppearanceOverrides = new Set([
  'overlay',
  'desaturated',
  'original',
  'muted'
]);
const normalizeLegacyAppearanceOverride = (value: unknown) =>
  legacyAppearanceOverrides.has(value as string) ? String(value) : undefined;

const requiredFieldsMessage =
  'Name, summary, biography, portrait, and portrait alternative text are required.';
const portraitMessage = 'Choose an image from the media library.';

function mapMember(row: typeof teamMembers.$inferSelect): PersonRecord {
  return {
    id: row.id,
    translationGroupId: row.translationGroupId ?? undefined,
    sourceMemberId: row.sourceMemberId ?? undefined,
    locale: row.locale,
    name: row.name,
    summary: row.summary,
    biographyHtml: row.biographyHtml,
    image: `/media/${row.portraitMediaId}`,
    imageWidth: 150,
    imageHeight: 150,
    alt: row.portraitAlt,
    creditPending: false,
    needsReview: row.needsReview,
    translationStatus:
      row.translationStatus as PersonRecord['translationStatus'],
    sourceContentHash: row.sourceContentHash ?? undefined,
    sourceSnapshot:
      fromJsonColumn<TeamTranslationSourceSnapshot | null>(
        row.sourceSnapshot
      ) ?? undefined,
    order: row.sortOrder,
    portraitMediaId: row.portraitMediaId,
    appearanceOverride: row.appearanceOverride ?? undefined,
    lockVersion: row.lockVersion,
    status: row.status === 'published' ? 'published' : 'draft'
  };
}

async function portraitAssets(
  mediaIds: readonly (string | undefined)[]
): Promise<Map<string, LocalizedRecordMediaAsset>> {
  const ids = [...new Set(mediaIds.flatMap((id) => (id ? [id] : [])))];
  if (!db || !ids.length) return new Map();
  const rows = await db
    .select()
    .from(mediaAssets)
    .where(inArray(mediaAssets.id, ids));
  return new Map(rows.map((asset) => [asset.id, asset]));
}

export const peopleRecordStore = createLocalizedRecordStore({
  entityType: 'team_member',
  tables: {
    records: teamMembers,
    publications: teamMemberPublications,
    groups: teamMemberGroups
  },
  columns: {
    id: teamMembers.id,
    locale: teamMembers.locale,
    status: teamMembers.status,
    lockVersion: teamMembers.lockVersion,
    createdAt: teamMembers.createdAt,
    updatedAt: teamMembers.updatedAt,
    translationGroupId: teamMembers.translationGroupId,
    sourceId: teamMembers.sourceMemberId,
    needsReview: teamMembers.needsReview,
    translationStatus: teamMembers.translationStatus,
    sourceContentHash: teamMembers.sourceContentHash,
    sourceSnapshot: teamMembers.sourceSnapshot,
    sortOrder: teamMembers.sortOrder,
    seedKey: teamMembers.seedKey,
    seedOwned: teamMembers.seedOwned,
    editedSinceSeed: teamMembers.editedSinceSeed
  },
  publicationColumns: {
    id: teamMemberPublications.id,
    recordId: teamMemberPublications.memberId,
    locale: teamMemberPublications.locale,
    snapshot: teamMemberPublications.snapshot,
    publishedAt: teamMemberPublications.publishedAt,
    publishedBy: teamMemberPublications.publishedBy
  },
  groupColumns: {
    id: teamMemberGroups.id,
    sourceRecordId: teamMemberGroups.sourceMemberId
  },
  audit: {
    create: 'team.create.draft',
    translate: 'team.translation.create',
    update: 'team.update.draft',
    publish: 'team.update.publish',
    reorder: 'team.reorder',
    remove: 'team.delete'
  },
  fromRow: mapMember,
  present: async (records, context) => {
    const assets = await portraitAssets(
      records.map((member) => member.portraitMediaId)
    );
    return Promise.all(
      records.map(async (member) => {
        const asset = assets.get(member.portraitMediaId ?? '');
        // A list reports the stored portrait as it stands; a single record uses
        // it only when the asset is an image.
        const usable =
          context.operation === 'list' || asset?.mimeType.startsWith('image/')
            ? asset
            : undefined;
        return {
          ...member,
          imageWidth: usable?.width ?? 150,
          imageHeight: usable?.height ?? 150,
          credit: usable?.credit ?? undefined,
          creditPending: usable?.creditPending ?? false,
          // Only lists resolve responsive sources; single records never did.
          ...(context.operation === 'list'
            ? { imageMedia: await resolveResponsiveImageSource(member.image) }
            : {}),
          appearanceOverride:
            context.operation === 'list'
              ? member.appearanceOverride
              : normalizeLegacyAppearanceOverride(member.appearanceOverride)
        };
      })
    );
  },
  publicationSnapshot: (_member, row) => ({
    id: row.id,
    locale: row.locale,
    name: row.name,
    summary: row.summary,
    biographyHtml: row.biographyHtml,
    portraitMediaId: row.portraitMediaId,
    portraitAlt: row.portraitAlt,
    appearanceOverride: row.appearanceOverride,
    needsReview: row.needsReview,
    translationStatus: row.translationStatus,
    sourceContentHash: row.sourceContentHash,
    sourceSnapshot: row.sourceSnapshot
  }),
  overlayPublished: (row, snapshot) => ({
    ...row,
    appearanceOverride: Object.hasOwn(snapshot, 'appearanceOverride')
      ? ((snapshot.appearanceOverride as string | null | undefined) ?? null)
      : null
  }),
  label: (member) => member.name,
  input: {
    create: async (input, context) => {
      const name = text(input.name, 180);
      const summary = text(input.summary, 3000);
      const biographyHtml = sanitizeRichText(String(input.biographyHtml ?? ''));
      const portraitMediaId = text(input.portraitMediaId, 36);
      const portraitAlt = text(input.portraitAlt, 500);
      if (
        !name ||
        !summary ||
        !biographyHtml ||
        !portraitMediaId ||
        !portraitAlt
      )
        return { ok: false, status: 400, message: requiredFieldsMessage };
      const asset = await context.mediaAsset(portraitMediaId);
      if (!asset?.mimeType.startsWith('image/'))
        return { ok: false, status: 400, message: portraitMessage };
      return {
        ok: true,
        patch: {
          name,
          summary,
          biographyHtml,
          portraitMediaId,
          portraitAlt,
          appearanceOverride:
            normalizeLegacyAppearanceOverride(input.appearanceOverride) ?? null
        }
      };
    },
    update: async (input, current, row, context) => {
      const name =
        input.name === undefined ? current.name : text(input.name, 180);
      const summary =
        input.summary === undefined
          ? current.summary
          : text(input.summary, 3000);
      const biographyHtml =
        input.biographyHtml === undefined
          ? current.biographyHtml
          : sanitizeRichText(String(input.biographyHtml));
      const portraitMediaId =
        input.portraitMediaId === undefined
          ? row.portraitMediaId
          : text(input.portraitMediaId, 36);
      const portraitAlt =
        input.portraitAlt === undefined
          ? row.portraitAlt
          : text(input.portraitAlt, 500);
      const appearanceOverride =
        input.appearanceOverride === undefined
          ? row.appearanceOverride
          : (normalizeLegacyAppearanceOverride(input.appearanceOverride) ??
            null);
      if (
        !name ||
        !summary ||
        !biographyHtml ||
        !portraitMediaId ||
        !portraitAlt
      )
        return { ok: false, status: 400, message: requiredFieldsMessage };
      const asset = await context.mediaAsset(portraitMediaId);
      if (!asset?.mimeType.startsWith('image/'))
        return { ok: false, status: 400, message: portraitMessage };
      return {
        ok: true,
        patch: {
          name,
          summary,
          biographyHtml,
          portraitMediaId,
          portraitAlt,
          appearanceOverride
        }
      };
    }
  },
  translation: {
    snapshot: (member) =>
      teamTranslationSourceSnapshot({
        name: member.name,
        summary: member.summary,
        biographyHtml: member.biographyHtml,
        portraitAlt: member.alt
      }),
    hash: teamTranslationSourceHash,
    fieldsChanged: (before, after) =>
      before.name !== after.name ||
      before.summary !== after.summary ||
      before.biographyHtml !== after.biographyHtml ||
      before.alt !== after.alt,
    copyForTranslation: (_source, row) => ({
      name: row.name,
      summary: row.summary,
      biographyHtml: row.biographyHtml,
      portraitMediaId: row.portraitMediaId,
      portraitAlt: row.portraitAlt,
      appearanceOverride: row.appearanceOverride
    }),
    newGroupId: (_member, row) =>
      row.translationGroupId || row.seedKey || `team:editor:${row.id}`,
    guidance: teamTranslationReviewGuidance
  },
  media: {
    fields: {
      draft: ['portrait-draft'],
      published: ['portrait-published']
    },
    references: (member, phase) =>
      member.portraitMediaId
        ? [
            {
              mediaId: member.portraitMediaId,
              field: phase === 'draft' ? 'portrait-draft' : 'portrait-published'
            }
          ]
        : []
  },
  creation: {
    primaryLocaleOnly: true,
    identity: (id) => ({
      translationGroupId: `team:editor:${id}`,
      seedKey: `team:editor:${id}`
    })
  },
  invalidate: (locale) =>
    invalidateServerCache(locale ? `people:${locale}:` : 'people:'),
  messages: {
    unknownLocale: 'Unknown configured locale.',
    createPrimaryLocaleOnly:
      'Create new people in the primary source language, then add translations.',
    publishRequiresAdmin:
      'Publisher access is required to publish a team member.',
    missingLockVersion: 'Read this team member first and send its lockVersion.',
    notFound: 'Team member not found.',
    saveConflict:
      'This team member changed elsewhere. Read it again before saving.',
    sourceConflict:
      'The source team member changed or was removed. Read this translation again.',
    groupSaveConflict:
      'A team record changed while the translation group was being saved. Read it again before retrying.',
    targetLocale: 'Choose a configured target language.',
    sourceNotFound: 'The source team member was not found.',
    sourceLockConflict:
      'The source team member changed. Read it again before creating a translation.',
    translationFromPrimary:
      'Create translations directly from the primary source record.',
    translationExists: 'That team translation already exists.',
    translationCreateConflict:
      'That team translation was created concurrently.',
    reorderPayload:
      'Send every team member once with its current lockVersion, in the desired order.',
    reorderListChanged:
      'The team list changed. Read it again before reordering.',
    reorderLockConflict:
      'A team member changed. Read the list again before reordering.',
    reorderConflict:
      'The team list changed while it was being reordered. Read it again before retrying.',
    removeRequiresAdmin:
      'Administrator access is required to remove a team member.',
    removeDependants:
      'Remove this person’s translated records before removing the primary source record.',
    removeConflict:
      'This team member changed elsewhere. Read it again before removing it.'
  }
});

export async function listTeamMembers(
  locale?: string
): Promise<TeamResult<PersonRecord[]>> {
  return peopleRecordStore.list(locale, { includeDrafts: true });
}

export async function getTeamMember(
  id: string
): Promise<TeamResult<PersonRecord>> {
  return peopleRecordStore.get(id);
}

export async function createTeamMember(
  input: Record<string, unknown>,
  actor: TeamActor
): Promise<TeamResult<PersonRecord>> {
  return peopleRecordStore.create(input, actor);
}

export async function saveTeamMember(
  id: string,
  input: Record<string, unknown>,
  intent: 'save' | 'publish',
  actor: TeamActor
): Promise<TeamResult<PersonRecord>> {
  return peopleRecordStore.save(id, input, intent, actor);
}

export async function createTeamTranslation(
  sourceId: string,
  input: { locale: string; sourceLockVersion: number },
  actor: TeamActor
): Promise<TeamResult<{ member: PersonRecord; sourceLockVersion: number }>> {
  const result = await peopleRecordStore.createTranslation(
    sourceId,
    input,
    actor
  );
  if (!result.ok) return result;
  return {
    ok: true,
    status: result.status,
    data: {
      member: result.data.record,
      sourceLockVersion: result.data.sourceLockVersion
    }
  };
}

export async function reorderTeamMembers(
  locale: string,
  items: Array<{ id: string; lockVersion: number }>,
  actor: TeamActor
): Promise<
  TeamResult<Array<{ id: string; order: number; lockVersion: number }>>
> {
  const reorder = peopleRecordStore.reorder;
  if (!reorder)
    throw new Error('The People record store has no display order.');
  return reorder(locale, items, actor);
}

export async function deleteTeamMember(
  id: string,
  lockVersion: number,
  actor: TeamActor
): Promise<TeamResult<{ id: string; name: string }>> {
  const result = await peopleRecordStore.remove(id, lockVersion, actor);
  if (!result.ok) return result;
  return {
    ok: true,
    status: result.status,
    // People always supplies the label, so removal always names the person.
    data: { id: result.data.id, name: result.data.name! }
  };
}
