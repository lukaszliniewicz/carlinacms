import 'dotenv/config';
import '../src/lib/site/application';
import { createHash } from 'node:crypto';
import { and, count, desc, eq, inArray } from 'drizzle-orm';
import type { CorePageContent } from '@carlinacms/core/content-types';
import { db, pool } from '@carlinacms/sveltekit/server/db';
import {
  ensureSiteBaseline,
  type SiteBaselineResult
} from '@carlinacms/sveltekit/server/site-baseline';
import {
  mediaAssets,
  navigationItems,
  pageGroups,
  pagePublications,
  pages as pageTable,
  redirects as redirectTable,
  revisions,
  seedRuns,
  siteSettings
} from '@carlinacms/sveltekit/server/db/schema/core';
import {
  draftPageMediaReferences,
  publicationSnapshotMediaReferences,
  replacePageMediaUsages
} from '@carlinacms/sveltekit/server/content/page-media-usages';
import { reportSeededMarkup } from '@carlinacms/sveltekit/server/content/seed-markup';
import { fromJsonColumn } from '@carlinacms/sveltekit/server/db/json';
import {
  siteAddressKey,
  sitePagePath
} from '@carlinacms/sveltekit/server/content/site-content';
import { createsRedirectLoop } from '@carlinacms/sveltekit/server/redirect-validation';
import { siteContent } from '../src/lib/site/content';
import { siteDefinition } from '../src/lib/site/definition';
import { siteCmsRegistry } from '../src/lib/site/registry';

const { pages, navigation, settings, redirects, media, pageMedia } =
  siteContent;
const seedVersion = '__SITE_ID__:initial:1';
const force = process.argv.includes('--force');

if (!db) {
  throw new Error('DATABASE_URL is required. Apply migrations before seeding.');
}
const database = db;
reportSeededMarkup(pages, siteCmsRegistry);

type Transaction = Parameters<Parameters<typeof database.transaction>[0]>[0];
type SitePage = CorePageContent<string>;
interface LinkedMedia {
  readonly hero: string | null;
  readonly social: string | null;
  /** Keys the page uses whose asset is not in the media library yet. */
  readonly waiting: number;
}

const addedMessageKeys = (baseline: SiteBaselineResult) =>
  baseline.messages.reduce(
    (total, result) => total + result.addedKeys.length,
    0
  );
const publicationId = (pageId: string) =>
  `pub-${createHash('sha256').update(pageId).digest('hex').slice(0, 28)}`;
const redirectId = (fromPath: string) =>
  `seed-redirect-${createHash('sha256').update(fromPath).digest('hex').slice(0, 22)}`;

/**
 * Media ids by content key. `pnpm media:manifest --apply` imports the files
 * `content/media.json` lists and deduplicates them on their SHA-256, so the
 * stored checksum finds the asset a key names.
 */
async function importedMedia(tx: Transaction) {
  const keysByHash = new Map(
    media.map((asset) => [asset.sha256.toLowerCase(), asset.key])
  );
  if (!keysByHash.size) return new Map<string, string>();
  const rows = await tx
    .select({ id: mediaAssets.id, checksum: mediaAssets.checksum })
    .from(mediaAssets)
    .where(inArray(mediaAssets.checksum, [...keysByHash.keys()]));
  const ids = new Map<string, string>();
  for (const row of rows) {
    const key = keysByHash.get(row.checksum.toLowerCase());
    if (key) ids.set(key, row.id);
  }
  return ids;
}

function linkedMedia(page: SitePage, ids: Map<string, string>): LinkedMedia {
  const keys = pageMedia.get(page.id);
  const hero = keys?.hero ? (ids.get(keys.hero) ?? null) : null;
  const social = keys?.social ? (ids.get(keys.social) ?? null) : null;
  return {
    hero,
    social,
    waiting:
      Number(Boolean(keys?.hero && !hero)) +
      Number(Boolean(keys?.social && !social))
  };
}

/** The publication snapshot: the page as the full tier's reader maps it. */
/** The id of the revision the seed records when it first publishes a page. */
function seedRevisionId(pageId: string) {
  return `rev-${createHash('sha256').update(pageId).digest('hex').slice(0, 32)}`;
}

function snapshotOf(page: SitePage, linked: LinkedMedia): SitePage {
  return {
    ...page,
    ...(linked.hero ? { hero: `/media/${linked.hero}` } : {}),
    seo: {
      ...page.seo,
      ...(linked.social
        ? {
            socialImage: `/media/${linked.social}/social.jpg`,
            socialMediaId: linked.social
          }
        : {})
    }
  };
}

/**
 * Records the media a page and its publication use, so the library refuses
 * to delete it. References to media that is not in the library are dropped.
 */
async function recordMediaUsages(
  tx: Transaction,
  page: {
    id: string;
    kind: string;
    heroMediaId: string | null;
    socialMediaId: string | null;
    bodyHtml: string;
    structuredContent: unknown;
  },
  snapshot: SitePage | null
) {
  const surfaces = siteCmsRegistry.getEditableSurfacesFor('page', page.kind);
  await replacePageMediaUsages(tx, page.id, [
    draftPageMediaReferences(page, surfaces, siteCmsRegistry.blocks),
    snapshot
      ? publicationSnapshotMediaReferences(
          snapshot,
          surfaces,
          siteCmsRegistry.blocks
        )
      : null
  ]);
}

/**
 * Writes one page, its publication and its media usage rows. Returns false
 * when the stored page was edited since the seed and is left alone.
 */
async function writePage(
  tx: Transaction,
  page: SitePage,
  linked: LinkedMedia
): Promise<boolean> {
  const [existing] = await tx
    .select()
    .from(pageTable)
    .where(eq(pageTable.id, page.id))
    .limit(1);
  if (existing?.editedSinceSeed) return false;
  if (existing && !existing.seedOwned) {
    throw new Error(`Refusing to replace non-seed page ${page.id}.`);
  }

  const publishedAt =
    page.status === 'published'
      ? new Date(page.publishedAt ?? page.updatedAt)
      : null;
  const values = {
    id: page.id,
    seedKey: page.seedKey,
    pageGroupId: page.pageGroupId,
    locale: page.locale,
    slug: page.slug,
    kind: page.kind,
    status: page.status,
    needsReview: page.needsReview ?? false,
    translationStatus: page.translationStatus,
    sourcePageId: page.sourcePageId ?? null,
    sourceRevisionNumber: page.sourceRevisionNumber ?? null,
    translationBlockState: page.translationBlockState ?? null,
    translationFieldState: page.translationFieldState ?? null,
    h1: page.h1,
    eyebrow: page.eyebrow ?? null,
    introduction: page.introduction,
    bodyHtml: page.bodyHtml,
    structuredContent: page.structuredContent ?? null,
    heroVariant: page.heroVariant ?? 'split',
    heroMediaId: linked.hero,
    heroAlt: page.heroAlt ?? null,
    heroDecorative: page.heroDecorative ?? false,
    heroFocalX: page.heroFocalX ?? 50,
    heroFocalY: page.heroFocalY ?? 50,
    seoTitle: page.seo.title,
    metaDescription: page.seo.description,
    socialTitle: page.seo.socialTitle ?? null,
    socialDescription: page.seo.socialDescription ?? null,
    socialMediaId: linked.social,
    socialImageAlt: page.seo.socialImageAlt,
    excludeFromSearch: page.seo.excludeFromSearch ?? false,
    lockVersion: page.lockVersion,
    publishedAt,
    seedOwned: true,
    editedSinceSeed: false
  };
  if (existing) {
    await tx.update(pageTable).set(values).where(eq(pageTable.id, page.id));
  } else {
    await tx.insert(pageTable).values(values);
  }

  const snapshot = publishedAt ? snapshotOf(page, linked) : null;
  if (publishedAt && snapshot) {
    await tx
      .insert(pagePublications)
      .values({
        id: publicationId(page.id),
        pageId: page.id,
        pageGroupId: page.pageGroupId,
        locale: page.locale,
        slug: page.slug,
        kind: page.kind,
        snapshot,
        publishedAt
      })
      .onDuplicateKeyUpdate({
        set: {
          pageGroupId: page.pageGroupId,
          locale: page.locale,
          slug: page.slug,
          kind: page.kind,
          snapshot,
          publishedAt
        }
      });
    // The publication is the page's first recorded revision too, so History
    // has something to show for a seeded page. An existing revision is kept.
    const [latest] = await tx
      .select({ revisionNumber: revisions.revisionNumber })
      .from(revisions)
      .where(
        and(eq(revisions.entityType, 'page'), eq(revisions.entityId, page.id))
      )
      .orderBy(desc(revisions.revisionNumber))
      .limit(1);
    if (!latest) {
      await tx.insert(revisions).values({
        id: seedRevisionId(page.id),
        entityType: 'page',
        entityId: page.id,
        locale: page.locale,
        revisionNumber: 1,
        snapshot,
        createdAt: publishedAt
      });
    }
  } else {
    // A page the files now mark as a draft leaves the site.
    await tx
      .delete(pagePublications)
      .where(eq(pagePublications.pageId, page.id));
  }

  await recordMediaUsages(tx, values, snapshot);
  return true;
}

/**
 * Links media imported after the first seed to a page that uses it. Only
 * the media columns and the publication's media change: an editor may have
 * unpublished the page or had its translation flagged without editing it,
 * and a re-run of setup must not undo that.
 */
async function linkPageMedia(
  tx: Transaction,
  page: SitePage,
  linked: LinkedMedia
): Promise<boolean> {
  // The lock holds an editor's save until this transaction commits, so the
  // check below stays true while the media is linked.
  const [row] = await tx
    .select()
    .from(pageTable)
    .where(eq(pageTable.id, page.id))
    .limit(1)
    .for('update');
  if (!row?.seedOwned || row.editedSinceSeed) return false;
  const heroMediaId = linked.hero ?? row.heroMediaId;
  const socialMediaId = linked.social ?? row.socialMediaId;
  if (row.heroMediaId === heroMediaId && row.socialMediaId === socialMediaId) {
    return false;
  }
  await tx
    .update(pageTable)
    .set({ heroMediaId, socialMediaId })
    .where(eq(pageTable.id, page.id));

  const [publication] = await tx
    .select({ snapshot: pagePublications.snapshot })
    .from(pagePublications)
    .where(eq(pagePublications.pageId, page.id))
    .limit(1);
  let snapshot: SitePage | null = null;
  if (publication) {
    const current = fromJsonColumn<SitePage>(publication.snapshot);
    snapshot = snapshotOf(current, linked);
    await tx
      .update(pagePublications)
      .set({ snapshot })
      .where(eq(pagePublications.pageId, page.id));
  }
  // The first seed recorded the publication as revision 1 before the media
  // existed. Complete that revision too, so restoring it keeps the images;
  // revisions an editor created have other ids and are left alone.
  const [seeded] = await tx
    .select({ snapshot: revisions.snapshot })
    .from(revisions)
    .where(eq(revisions.id, seedRevisionId(page.id)))
    .limit(1);
  if (seeded) {
    await tx
      .update(revisions)
      .set({
        snapshot: snapshotOf(fromJsonColumn<SitePage>(seeded.snapshot), linked)
      })
      .where(eq(revisions.id, seedRevisionId(page.id)));
  }
  await recordMediaUsages(tx, { ...row, heroMediaId, socialMediaId }, snapshot);
  return true;
}

const waitingNote = (waiting: number) =>
  waiting
    ? ` ${waiting} media reference${waiting === 1 ? ' waits' : 's wait'} for ` +
      'pnpm media:manifest --manifest content/media.json --root content/media ' +
      '--apply --actor-id <administrator id>; run pnpm db:seed again after it.'
    : '';

const [applied] = await database
  .select()
  .from(seedRuns)
  .where(eq(seedRuns.id, seedVersion))
  .limit(1);

if (applied) {
  const baseline = await ensureSiteBaseline(siteDefinition);
  // Media imported after the first seed is linked to the pages that use it,
  // unless an editor has changed the page since.
  const { linkedPages, waiting } = await database.transaction(async (tx) => {
    const ids = await importedMedia(tx);
    let linkedPages = 0;
    let waiting = 0;
    for (const page of pages) {
      if (!pageMedia.has(page.id)) continue;
      const linked = linkedMedia(page, ids);
      waiting += linked.waiting;
      if (!linked.hero && !linked.social) continue;
      if (await linkPageMedia(tx, page, linked)) linkedPages += 1;
    }
    return { linkedPages, waiting };
  });
  console.log(
    `Seed ${seedVersion} is already applied; reconciled ` +
      `${addedMessageKeys(baseline)} missing locale-message keys and linked ` +
      `media to ${linkedPages} page${linkedPages === 1 ? '' : 's'}.` +
      waitingNote(waiting)
  );
  await pool?.end();
  process.exit(0);
}

const [{ value: pageCount }] = await database
  .select({ value: count() })
  .from(pageTable);
if (pageCount > 0 && !force) {
  throw new Error(
    'The database already contains pages. Re-run with --force only after reviewing the site-owned seed; edited records are never overwritten.'
  );
}

// The engine owns the configuration, language and interface-message rows
// every site needs; it only adds what is missing.
const baseline = await ensureSiteBaseline(siteDefinition);

const waiting = await database.transaction(async (tx) => {
  const groups = new Map(pages.map((page) => [page.pageGroupId, page]));
  for (const [groupId, representative] of groups) {
    const source =
      pages.find(
        (page) => page.pageGroupId === groupId && !page.sourcePageId
      ) ??
      pages.find(
        (page) =>
          page.pageGroupId === groupId &&
          page.locale === siteDefinition.localization.primaryLocale
      ) ??
      representative;
    await tx
      .insert(pageGroups)
      .values({
        id: groupId,
        defaultLocale: source.locale,
        sourcePageId: source.id
      })
      .onDuplicateKeyUpdate({ set: { id: groupId } });
  }

  const ids = await importedMedia(tx);
  let waiting = 0;
  for (const page of pages) {
    const linked = linkedMedia(page, ids);
    waiting += linked.waiting;
    await writePage(tx, page, linked);
  }

  for (const item of navigation) {
    const seedKey = `navigation:${item.area}:${item.order}`;
    const [existing] = await tx
      .select()
      .from(navigationItems)
      .where(eq(navigationItems.id, item.id))
      .limit(1);
    if (existing?.editedSinceSeed) continue;
    if (existing && !existing.seedOwned) {
      throw new Error(`Refusing to replace non-seed navigation ${item.id}.`);
    }
    const values = {
      id: item.id,
      seedKey,
      translationGroupId: seedKey,
      locale: item.locale,
      area: item.area,
      label: item.label,
      href: item.href,
      external: item.external ?? false,
      sortOrder: item.order,
      status: 'published',
      lockVersion: 1,
      seedOwned: true,
      editedSinceSeed: false
    };
    if (existing) {
      await tx
        .update(navigationItems)
        .set(values)
        .where(eq(navigationItems.id, item.id));
    } else {
      await tx.insert(navigationItems).values(values);
    }
  }

  for (const [locale, payload] of Object.entries(settings)) {
    const id = `settings-${locale}`;
    const [existing] = await tx
      .select()
      .from(siteSettings)
      .where(eq(siteSettings.id, id))
      .limit(1);
    if (existing?.editedSinceSeed) continue;
    if (existing && !existing.seedOwned) {
      throw new Error(`Refusing to replace non-seed settings ${id}.`);
    }
    const values = {
      id,
      seedKey: 'settings:site',
      locale,
      payload,
      lockVersion: 1,
      seedOwned: true,
      editedSinceSeed: false
    };
    if (existing) {
      await tx.update(siteSettings).set(values).where(eq(siteSettings.id, id));
    } else {
      await tx.insert(siteSettings).values(values);
    }
  }

  // A redirect someone already manages is left as it is. The others are
  // checked against what the database already serves, as the redirect editor
  // checks them: none may start at a live page or close a loop.
  const edges = await tx
    .select({
      id: redirectTable.id,
      fromPath: redirectTable.fromPath,
      toPath: redirectTable.toPath,
      active: redirectTable.active
    })
    .from(redirectTable);
  const livePaths = new Set(
    (
      await tx
        .select({
          locale: pagePublications.locale,
          slug: pagePublications.slug
        })
        .from(pagePublications)
    ).map((page) => siteAddressKey(sitePagePath(page)))
  );
  for (const redirect of redirects) {
    const managed = edges.some(
      (edge) => siteAddressKey(edge.fromPath) === siteAddressKey(redirect.from)
    );
    if (managed) continue;
    const candidate = {
      id: redirectId(redirect.from),
      fromPath: redirect.from,
      toPath: redirect.to,
      active: true
    };
    if (livePaths.has(siteAddressKey(redirect.from))) {
      throw new Error(
        `content/redirects.json redirects ${redirect.from}, which is a live page in the database.`
      );
    }
    if (createsRedirectLoop(edges, candidate)) {
      throw new Error(
        `content/redirects.json redirects ${redirect.from} into a loop with the database's redirects.`
      );
    }
    edges.push(candidate);
    await tx.insert(redirectTable).values({
      id: redirectId(redirect.from),
      fromPath: redirect.from,
      toPath: redirect.to,
      statusCode: redirect.status,
      active: true
    });
  }

  await tx.insert(seedRuns).values({
    id: seedVersion,
    version: '1',
    manifest: {
      pages: pages.length,
      navigation: navigation.length,
      redirects: redirects.length,
      media: media.length,
      locales: siteDefinition.localization.locales.length
    }
  });
  return waiting;
});

console.log(
  `Applied seed ${seedVersion}: ${pages.length} pages, ` +
    `${navigation.length} navigation items, ` +
    `${redirects.length} redirects, ` +
    `${siteDefinition.localization.locales.length} locales, ` +
    `${addedMessageKeys(baseline)} module locale-message keys.` +
    waitingNote(waiting)
);
await pool?.end();
