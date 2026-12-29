import 'dotenv/config';
import '../src/lib/site/application';
import { createHash } from 'node:crypto';
import { count, and, desc, eq } from 'drizzle-orm';
import { reportSeededMarkup } from '@carlinacms/sveltekit/server/content/seed-markup';
import { db, pool } from '@carlinacms/sveltekit/server/db';
import {
  ensureSiteBaseline,
  type SiteBaselineResult
} from '@carlinacms/sveltekit/server/site-baseline';
import {
  navigationItems,
  pageGroups,
  pagePublications,
  pages as pageTable,
  revisions,
  seedRuns,
  siteSettings
} from '@carlinacms/sveltekit/server/db/schema/core';
import { navigation, pages, settings } from '../src/lib/site/content';
import { northstarSiteDefinition as siteDefinition } from '../src/lib/site/definition';
import { northstarCmsRegistry } from '../src/lib/site/registry';

const seedVersion = 'northstar:initial:1';
const force = process.argv.includes('--force');

if (!db) {
  throw new Error('DATABASE_URL is required. Apply migrations before seeding.');
}
reportSeededMarkup(pages, northstarCmsRegistry);

const [applied] = await db
  .select()
  .from(seedRuns)
  .where(eq(seedRuns.id, seedVersion))
  .limit(1);
const addedMessageKeys = (baseline: SiteBaselineResult) =>
  baseline.messages.reduce(
    (total, result) => total + result.addedKeys.length,
    0
  );

if (applied) {
  const baseline = await ensureSiteBaseline(siteDefinition);
  console.log(
    `Seed ${seedVersion} is already applied; reconciled ` +
      `${addedMessageKeys(baseline)} missing locale-message keys.`
  );
  await pool?.end();
  process.exit(0);
}

const [{ value: pageCount }] = await db
  .select({ value: count() })
  .from(pageTable);
if (pageCount > 0 && !force) {
  throw new Error(
    'The database already contains pages. Re-run with --force only after reviewing the site-owned seed; edited records are never overwritten.'
  );
}

const publicationId = (pageId: string) =>
  `pub-${createHash('sha256').update(pageId).digest('hex').slice(0, 28)}`;

// The engine owns the configuration, language and interface-message rows
// every site needs; it only adds what is missing.
const baseline = await ensureSiteBaseline(siteDefinition);

await db.transaction(async (tx) => {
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

  for (const page of pages) {
    const [existing] = await tx
      .select()
      .from(pageTable)
      .where(eq(pageTable.id, page.id))
      .limit(1);
    if (existing?.editedSinceSeed) continue;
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
      heroMediaId: null,
      heroAlt: page.heroAlt ?? null,
      heroDecorative: page.heroDecorative ?? false,
      heroFocalX: page.heroFocalX ?? 50,
      heroFocalY: page.heroFocalY ?? 50,
      seoTitle: page.seo.title,
      metaDescription: page.seo.description,
      socialTitle: page.seo.socialTitle ?? null,
      socialDescription: page.seo.socialDescription ?? null,
      socialMediaId: null,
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

    if (publishedAt) {
      await tx
        .insert(pagePublications)
        .values({
          id: publicationId(page.id),
          pageId: page.id,
          pageGroupId: page.pageGroupId,
          locale: page.locale,
          slug: page.slug,
          kind: page.kind,
          snapshot: page,
          publishedAt
        })
        .onDuplicateKeyUpdate({
          set: {
            pageGroupId: page.pageGroupId,
            locale: page.locale,
            slug: page.slug,
            kind: page.kind,
            snapshot: page,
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
          id: `rev-${createHash('sha256').update(page.id).digest('hex').slice(0, 32)}`,
          entityType: 'page',
          entityId: page.id,
          locale: page.locale,
          revisionNumber: 1,
          snapshot: page,
          createdAt: publishedAt
        });
      }
    }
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

  await tx.insert(seedRuns).values({
    id: seedVersion,
    version: '1',
    manifest: {
      pages: pages.length,
      navigation: navigation.length,
      locales: siteDefinition.localization.locales.length
    }
  });
});

console.log(
  `Applied seed ${seedVersion}: ${pages.length} pages, ` +
    `${navigation.length} navigation items, ` +
    `${siteDefinition.localization.locales.length} locales, ` +
    `${addedMessageKeys(baseline)} module locale-message keys.`
);
await pool?.end();
