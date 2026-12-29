import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  test,
  type Dialog,
  type Locator,
  type Page
} from '@playwright/test';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FIXTURE_IMAGE,
  gotoPages,
  saveAuthState,
  signInWithTemporaryPassword,
  withSignedInPage
} from './helpers';

const fixtureDirectory = path.dirname(fileURLToPath(import.meta.url));
const fixtureImagePath = path.join(fixtureDirectory, 'fixtures', FIXTURE_IMAGE);

const PAGE_SLUG = 'browser-suite-page';
const TRANSLATION_SLUG = 'browser-suite-page-de';
const MOVED_SLUG = 'browser-suite-page-moved';
const FEATURE_SLUG = 'browser-suite-features';
const HEADING = 'Browser suite page, edited in the browser';
const INTRODUCTION =
  'This introduction was edited by the browser suite before publishing.';
const BODY_TEXT = 'Added from the block palette by the browser suite.';
const HERO_ALT = 'Teal square used as the hero image by the browser suite';
const TRANSLATION_HEADING = 'Im Browser bearbeitete Seite';
const TRANSLATION_INTRODUCTION =
  'Diese Einleitung wurde von der Browser-Suite vor der Veröffentlichung bearbeitet.';

async function nextFrames(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      )
  );
}

async function selectRight(page: Page, characters: number) {
  await page.keyboard.down('Shift');
  for (let index = 0; index < characters; index += 1)
    await page.keyboard.press('ArrowRight');
  await page.keyboard.up('Shift');
  // The editor places its toolbar in the next animation frame.
  await nextFrames(page);
}

async function expectToolbarBySelection(page: Page, when: string) {
  await expect(
    page.getByRole('toolbar', {
      name: 'Contextual editing controls',
      exact: true
    })
  ).toBeVisible();
  const boxes = await page.evaluate(() => {
    const toolbarRect = document
      .querySelector('.inline-text-toolbar')
      ?.getBoundingClientRect();
    const selection = window.getSelection();
    const range = selection?.rangeCount
      ? selection.getRangeAt(0).getBoundingClientRect()
      : null;
    if (!toolbarRect || !range) return null;
    return {
      toolbar: {
        x: toolbarRect.x,
        right: toolbarRect.right,
        bottom: toolbarRect.bottom
      },
      selection: { x: range.x, y: range.y, right: range.right },
      viewport: document.documentElement.clientWidth
    };
  });
  expect(boxes, `toolbar and selection boxes ${when}`).not.toBeNull();
  const { toolbar, selection, viewport } = boxes!;
  // Centred, or as near as the edge of the window allows.
  const nearest = 8 + (toolbar.right - toolbar.x) / 2;
  const centre = Math.min(
    Math.max((selection.x + selection.right) / 2, nearest),
    viewport - nearest
  );
  expect(
    Math.abs((toolbar.x + toolbar.right) / 2 - centre),
    `toolbar centred on the selection ${when}`
  ).toBeLessThan(48);
  expect(
    toolbar.bottom,
    `toolbar sits just above the selection ${when}`
  ).toBeLessThanOrEqual(selection.y + 8);
  expect(
    selection.y - toolbar.bottom,
    `toolbar close to the selection ${when}`
  ).toBeLessThan(48);
}

function editingToolbar(page: Page) {
  return page.getByRole('complementary', { name: 'Editing controls' });
}

/** An image that answered 404 is still visible to Playwright, but has no size. */
async function expectImageLoaded(image: Locator) {
  await image.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      image.evaluate((element) => (element as HTMLImageElement).naturalWidth)
    )
    .toBeGreaterThan(0);
}

/** The editor's buttons do nothing until the page has hydrated. */
async function editorReady(page: Page) {
  // A field becomes editable at that point.
  await expect(page.getByLabel('Page heading', { exact: true })).toBeEditable();
}

function replaceText(
  page: Page,
  locator: ReturnType<Page['getByLabel']>,
  text: string
) {
  return (async () => {
    // A field becomes editable once the page has hydrated.
    await expect(locator).toBeEditable();
    await locator.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.type(text);
    await expect(locator).toHaveText(text);
  })();
}

/**
 * Click Publish in the frontend editing toolbar and wait for the publish
 * request itself, rather than for a status label that may also mean a
 * plain draft save.
 */
async function publishFromToolbar(page: Page) {
  const published = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      (response.request().postData() ?? '').includes('publish'),
    { timeout: 30_000 }
  );
  await editingToolbar(page)
    .getByRole('button', { name: 'Publish', exact: true })
    .click();
  const response = await published;
  expect(response.ok(), 'the publish request succeeded').toBe(true);
}

// The tests share one disposable database and administrator, and run in
// declaration order on one worker (see playwright.config.ts). The main
// path changes the temporary password first; the later tests sign in with
// the chosen password.
//
// The main path edits in the frontend editor, which is the editor a
// created page opens in and the one P2.1 built the panels around. A later
// test checks that the full admin page editor loads.
test.describe.serial('browser suite', () => {
  test('editor main path: sign in, create, edit, translate and publish', async ({
    page,
    browser
  }) => {
    await test.step('sign in and change the temporary password', async () => {
      await signInWithTemporaryPassword(page);
      // Later tests reuse this one session (see withSignedInPage).
      await saveAuthState(page);
    });

    await test.step('upload the fixture image to the media library', async () => {
      await page.goto('/admin/media');
      await expect(
        page.getByRole('heading', { name: 'Media library', exact: true })
      ).toBeVisible();
      await page
        .getByLabel('Choose a file', { exact: true })
        .setInputFiles(fixtureImagePath);
      await page
        .getByRole('button', { name: 'Upload selected file', exact: true })
        .click();
      await expect(
        page.getByText(FIXTURE_IMAGE, { exact: true }).first()
      ).toBeVisible();
    });

    await test.step('the media library shows its thumbnail', async () => {
      const thumbnail = page
        .getByRole('article')
        .filter({ hasText: FIXTURE_IMAGE })
        .locator('img');
      // The library shows the original until the worker has made the thumbnail.
      await expect(async () => {
        await page.reload();
        await expect(thumbnail).toHaveAttribute(
          'src',
          /^\/media\/[\w-]+\/\d+\.webp$/u,
          { timeout: 1_000 }
        );
      }).toPass({ timeout: 30_000 });
      await expectImageLoaded(thumbnail);
    });

    await test.step('create the original page', async () => {
      await gotoPages(page);
      await page
        .getByLabel('Page heading', { exact: true })
        .fill('Browser suite page');
      await page
        .getByLabel('Address after /en/', { exact: true })
        .fill(PAGE_SLUG);
      await page
        .getByLabel('Introduction', { exact: true })
        .fill('Created by the browser suite.');
      await page
        .getByRole('button', { name: 'Create original draft', exact: true })
        .click();
      // Creation opens the page in the frontend editor.
      await expect(page).toHaveURL(
        new RegExp(`/en/${PAGE_SLUG}\\?edit=1$`, 'u')
      );
      await expect(
        page.getByLabel('Page heading', { exact: true })
      ).toBeVisible();
    });

    await test.step('edit its text, insert a block and choose the hero image', async () => {
      await replaceText(
        page,
        page.getByLabel('Page heading', { exact: true }),
        HEADING
      );
      await replaceText(
        page,
        page.getByLabel('Introduction', { exact: true }),
        INTRODUCTION
      );

      // ProseMirror's editable element carries no textbox role, so select
      // it by its contenteditable attribute inside the labelled group.
      const body = page
        .getByRole('group', { name: 'Page content' })
        .locator('[contenteditable="true"]');
      await expect(body).toBeVisible();
      await editingToolbar(page)
        .getByRole('button', { name: 'Add block', exact: true })
        .click();
      const palette = page.getByRole('complementary', { name: 'Add block' });
      await expect(palette).toBeVisible();
      await palette
        .getByRole('button', { name: /Paragraph/u })
        .first()
        .click();
      // The text toolbar floats above the caret, over the block before it.
      await body
        .locator('> p')
        .last()
        .click({ position: { x: 5, y: 5 } });
      await page.keyboard.type(BODY_TEXT);
      await expect(body).toContainText(BODY_TEXT);

      await page
        .getByRole('button', { name: /Hero image/u })
        .first()
        .click();
      const dialog = page.getByRole('dialog', { name: 'Hero image' });
      const choice = dialog.getByRole('button', {
        name: `Use: ${FIXTURE_IMAGE}`,
        exact: true
      });
      await expectImageLoaded(choice.locator('img'));
      await choice.click();
      await dialog
        .getByLabel('Image description', { exact: true })
        .fill(HERO_ALT);
      await dialog.getByRole('button', { name: 'Close', exact: true }).click();
      await expect(dialog).toBeHidden();
    });

    await test.step('publish the original page', async () => {
      await publishFromToolbar(page);
    });

    await test.step('create the German translation', async () => {
      await gotoPages(page);
      const row = page.getByRole('row').filter({
        has: page.getByRole('link', { name: HEADING, exact: true })
      });
      await row
        .getByText('Create translation: German', { exact: true })
        .click();
      await row
        .getByLabel('Address after /de/', { exact: true })
        .fill(TRANSLATION_SLUG);
      await row
        .getByRole('button', { name: 'Create draft', exact: true })
        .click();
      // Creation redirects into the admin translation workspace.
      await expect(page).toHaveURL(
        new RegExp(
          `/admin/edit/de/${TRANSLATION_SLUG}\\?translation=1&target=de$`,
          'u'
        )
      );
    });

    await test.step('edit and publish the translation', async () => {
      await page
        .getByText('Page heading, introduction and hero image', {
          exact: true
        })
        .click();
      // Each unit's target field is labelled by its unit heading and side.
      await page
        .getByRole('textbox', {
          name: 'Page heading Translation:',
          exact: true
        })
        .fill(TRANSLATION_HEADING);
      await page
        .getByRole('textbox', {
          name: 'Introduction Translation:',
          exact: true
        })
        .fill(TRANSLATION_INTRODUCTION);

      // Publishing a translation whose parts are not all marked reviewed
      // asks first (the site's advisory review policy).
      const acceptPublishAnyway = (dialog: Dialog) => {
        void dialog.accept();
      };
      page.on('dialog', acceptPublishAnyway);
      try {
        const published = page.waitForResponse(
          (response) =>
            ['PATCH', 'POST'].includes(response.request().method()) &&
            (response.request().postData() ?? '').includes('publish'),
          { timeout: 30_000 }
        );
        const publishTranslation = page.getByRole('button', {
          name: 'Publish translation',
          exact: true
        });
        if (await publishTranslation.isVisible().catch(() => false))
          await publishTranslation.click();
        else
          await page
            .getByRole('button', { name: 'Publish', exact: true })
            .click();
        const response = await published;
        expect(response.ok(), 'the publish request succeeded').toBe(true);
      } finally {
        page.off('dialog', acceptPublishAnyway);
      }
    });

    await test.step('show the new text on both public pages', async () => {
      const anonymous = await browser.newContext();
      try {
        const publicPage = await anonymous.newPage();

        await publicPage.goto(`/en/${PAGE_SLUG}`);
        await expect(
          publicPage.getByRole('heading', { name: HEADING, exact: true })
        ).toBeVisible();
        await expect(
          publicPage.getByText(INTRODUCTION, { exact: true })
        ).toBeVisible();
        await expect(
          publicPage.getByText(BODY_TEXT, { exact: true })
        ).toBeVisible();
        await expect(
          publicPage.getByRole('img', { name: HERO_ALT, exact: true })
        ).toBeVisible();

        await publicPage.goto(`/de/${TRANSLATION_SLUG}`);
        await expect(
          publicPage.getByRole('heading', {
            name: TRANSLATION_HEADING,
            exact: true
          })
        ).toBeVisible();
        await expect(
          publicPage.getByText(TRANSLATION_INTRODUCTION, { exact: true })
        ).toBeVisible();
      } finally {
        await anonymous.close();
      }
    });
  });

  // This suite found the full admin page editor returning HTTP 500 in the
  // production build: the server bundle held two copies of prosemirror-model,
  // and the editor's schema failed with "Schema is missing its top node
  // type". `carlinaCmsSsrNoExternal` in the site's Vite config fixes it.
  test('full admin page editor loads', async ({ browser }) => {
    await withSignedInPage(browser, async (page) => {
      await page.goto(`/admin/edit/en/${PAGE_SLUG}`);
      await expect(
        page.getByLabel('Page heading', { exact: true })
      ).toBeVisible();
    });
  });

  // Serious and critical axe violations the maintainer has seen and not yet
  // decided on. Anything not listed here fails the suite. The P2.6 baselines
  // (pill and paired-link contrast, the hidden fallback textareas, the media
  // card's name) are fixed in the engine, so the list is empty again.
  const axeBaseline: ReadonlyArray<{
    page: string;
    id: string;
    reason: string;
  }> = [];

  async function expectNoSeriousAxe(page: Page, pageName: string) {
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    const serious = results.violations.filter(
      (violation) =>
        violation.impact === 'serious' || violation.impact === 'critical'
    );
    for (const violation of serious) {
      const baselined = axeBaseline.some(
        (entry) => entry.page === pageName && entry.id === violation.id
      );
      const targets = violation.nodes
        .slice(0, 5)
        .map((node) => node.target.join(' '))
        .join('; ');
      console.log(
        `axe ${pageName}: ${violation.impact} ${violation.id} (${violation.help})${targets ? ` at ${targets}` : ''}${baselined ? ' [baselined]' : ''}`
      );
      test.info().annotations.push({
        type: `${pageName} axe ${violation.impact} ${violation.id}${baselined ? ' (baselined)' : ''}`,
        description: violation.help
      });
    }
    const unbaselined = serious.filter(
      (violation) =>
        !axeBaseline.some(
          (entry) => entry.page === pageName && entry.id === violation.id
        )
    );
    expect(
      unbaselined.map((violation) => `${violation.impact} ${violation.id}`),
      `${pageName} has unbaselined serious or critical axe violations`
    ).toEqual([]);
  }

  test('axe: sign-in page', async ({ page }) => {
    await page.goto('/admin/login');
    await expect(
      page.getByRole('heading', { name: 'Sign in', exact: true })
    ).toBeVisible();
    await expectNoSeriousAxe(page, 'sign-in');
  });

  test('axe: dashboard', async ({ browser }) => {
    await withSignedInPage(browser, async (page) => {
      await page.goto('/admin');
      await expectNoSeriousAxe(page, 'dashboard');
    });
  });

  test('axe: page list', async ({ browser }) => {
    await withSignedInPage(browser, async (page) => {
      await gotoPages(page);
      await expectNoSeriousAxe(page, 'page-list');
    });
  });

  test('axe: page editor', async ({ browser }) => {
    await withSignedInPage(browser, async (page) => {
      await page.goto(`/en/${PAGE_SLUG}?edit=1`);
      await expect(
        page.getByLabel('Page heading', { exact: true })
      ).toBeVisible();
      await expectNoSeriousAxe(page, 'page-editor');
    });
  });

  test('axe: translation view', async ({ browser }) => {
    await withSignedInPage(browser, async (page) => {
      await page.goto(`/de/${TRANSLATION_SLUG}?edit=1&translate=1`);
      await expect(
        page.getByRole('heading', {
          name: 'Original: English · Translation: German',
          exact: true
        })
      ).toBeVisible();
      await expectNoSeriousAxe(page, 'translation-view');
    });
  });

  test('axe: media library', async ({ browser }) => {
    await withSignedInPage(browser, async (page) => {
      await page.goto('/admin/media');
      await expect(
        page.getByRole('heading', { name: 'Media library', exact: true })
      ).toBeVisible();
      await expectNoSeriousAxe(page, 'media-library');
    });
  });

  test('axe: public page', async ({ browser }) => {
    const anonymous = await browser.newContext();
    try {
      const publicPage = await anonymous.newPage();
      await publicPage.goto(`/en/${PAGE_SLUG}`);
      await expect(
        publicPage.getByRole('heading', { name: HEADING, exact: true })
      ).toBeVisible();
      await expectNoSeriousAxe(publicPage, 'public-page');
    } finally {
      await anonymous.close();
    }
  });

  test('German public page: the chrome is labelled in German', async ({
    browser
  }) => {
    const anonymous = await browser.newContext();
    try {
      const publicPage = await anonymous.newPage();
      await publicPage.goto('/de');
      await expect(
        publicPage.getByRole('navigation', { name: 'Hauptnavigation' })
      ).toBeVisible();
      await expect(
        publicPage.getByRole('navigation', { name: 'Fußzeilennavigation' })
      ).toBeVisible();
      await expect(
        publicPage.getByRole('navigation', { name: 'Sprache wählen' })
      ).toBeVisible();
      await expect(
        publicPage.getByRole('link', { name: 'Zum Inhalt springen' })
      ).toHaveCount(1);
      // The home link keeps its visible name first, as WCAG 2.5.3 asks.
      await expect(
        publicPage
          .getByRole('banner')
          .getByRole('link', { name: /^Northstar.*, Startseite$/u })
      ).toBeVisible();

      // No English chrome label remains in any accessible name or title,
      // including the closed media viewer and the theme toggle.
      const english = [
        'Skip to content',
        'Primary navigation',
        'Footer navigation',
        'Choose language',
        'Media viewer',
        'Use light theme',
        'Use dark theme',
        'Use system theme',
        'Website home'
      ];
      const labels = await publicPage.evaluate(() => [
        ...[...document.querySelectorAll('[aria-label], [title]')].flatMap(
          (element) => [
            element.getAttribute('aria-label') ?? '',
            element.getAttribute('title') ?? ''
          ]
        ),
        ...[...document.querySelectorAll('a.skip-link')].map(
          (link) => link.textContent?.trim() ?? ''
        )
      ]);
      expect(labels.filter((label) => english.includes(label))).toEqual([]);
    } finally {
      await anonymous.close();
    }
  });

  async function tabUntilButtonFocused(
    page: Page,
    accessibleName: string,
    key: 'Tab' | 'Shift+Tab',
    maximumAttempts: number
  ) {
    for (let attempt = 0; attempt < maximumAttempts; attempt += 1) {
      await page.keyboard.press(key);
      const focused = await page.evaluate((name) => {
        const active = document.activeElement;
        return (
          active instanceof HTMLButtonElement &&
          (active.textContent ?? '').trim() === name
        );
      }, accessibleName);
      if (focused) return true;
    }
    return false;
  }

  test('keyboard: the block palette opens and closes with the keyboard', async ({
    browser
  }) => {
    await withSignedInPage(browser, async (page) => {
      await page.goto(`/en/${PAGE_SLUG}?edit=1`);
      await expect(
        page.getByLabel('Page heading', { exact: true })
      ).toBeVisible();
      await expect(editingToolbar(page)).toBeVisible();

      // The editing toolbar is last in the page, so its controls are a few
      // Shift+Tabs away; then Tab forward to the palette's close button.
      const addBlockFocused = await tabUntilButtonFocused(
        page,
        'Add block',
        'Shift+Tab',
        40
      );
      expect(addBlockFocused, 'Add block button reachable by keyboard').toBe(
        true
      );
      await page.keyboard.press('Enter');

      const palette = page.getByRole('complementary', { name: 'Add block' });
      await expect(palette).toBeVisible();

      const closeFocused = await tabUntilButtonFocused(
        page,
        'Close the list of blocks',
        'Tab',
        250
      );
      expect(closeFocused, 'Close the list of blocks reachable by Tab').toBe(
        true
      );
      await page.keyboard.press('Enter');
      await expect(palette).toBeHidden();
    });
  });

  test('keyboard: Escape closes the block palette and focus returns', async ({
    browser
  }) => {
    await withSignedInPage(browser, async (page) => {
      await page.goto(`/en/${PAGE_SLUG}?edit=1`);
      await editorReady(page);
      const addBlock = editingToolbar(page).getByRole('button', {
        name: 'Add block',
        exact: true
      });
      await addBlock.click();
      const palette = page.getByRole('complementary', { name: 'Add block' });
      await expect(palette).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(palette).toBeHidden();
      await expect(addBlock).toBeFocused();
    });
  });

  test('320px: dashboard and page editor do not scroll sideways', async ({
    browser
  }) => {
    await withSignedInPage(browser, async (page) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto('/admin');
      await expect(
        page.getByRole('heading', { name: 'Dashboard', exact: true })
      ).toBeVisible();

      const noSidewaysScroll = () =>
        page.evaluate(() => {
          const root = document.documentElement;
          return root.scrollWidth <= window.innerWidth + 1;
        });
      await expect.poll(noSidewaysScroll).toBe(true);

      await page.goto(`/en/${PAGE_SLUG}?edit=1`);
      await expect(
        page.getByLabel('Page heading', { exact: true })
      ).toBeVisible();
      await expect.poll(noSidewaysScroll).toBe(true);
    });
  });

  // P2.6 finding: at 1280 px the field chips covered the text they label
  // and one was clipped. The media chip sits on its image by design, so
  // its text box is a caption when the site shows one; the link and
  // visibility chips must clear the text they label, and no chip may be
  // cut by an overflow-hidden ancestor.
  test('1280px: field chips cover no field text and none is clipped', async ({
    browser
  }) => {
    await withSignedInPage(browser, async (page) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      for (const path of [
        `/en/${PAGE_SLUG}?edit=1`,
        '/en?edit=1',
        '/en/features?edit=1',
        '/en/privacy?edit=1'
      ]) {
        await page.goto(path);
        await expect(
          page.getByLabel('Page heading', { exact: true })
        ).toBeVisible();
        const report = await page.evaluate(() => {
          interface Box {
            x: number;
            y: number;
            right: number;
            bottom: number;
            width: number;
            height: number;
          }
          const box = (element: Element): Box => {
            const rect = element.getBoundingClientRect();
            return {
              x: rect.x,
              y: rect.y,
              right: rect.right,
              bottom: rect.bottom,
              width: rect.width,
              height: rect.height
            };
          };
          const intersects = (a: Box, b: Box) =>
            a.x < b.right - 1 &&
            a.right > b.x + 1 &&
            a.y < b.bottom - 1 &&
            a.bottom > b.y + 1;
          const chips = [
            ...document.querySelectorAll<HTMLElement>('.cms-edit-chip')
          ].filter((chip) => chip.getClientRects().length > 0);
          return chips.map((chip) => {
            const controls =
              chip.closest('.cms-edit-controls') ??
              chip.closest('.cms-edit-visible') ??
              chip.parentElement;
            let field: Element | null = null;
            if (controls?.classList.contains('cms-edit-media-controls'))
              field =
                controls.parentElement?.querySelector('figcaption') ?? null;
            else if (controls?.classList.contains('cms-edit-link-controls'))
              field =
                controls.parentElement?.querySelector('a') ??
                controls.parentElement ??
                null;
            else if (controls?.classList.contains('cms-edit-visible'))
              field =
                controls.querySelector('.cms-edit-visible-content') ?? null;
            const chipBox = box(chip);
            let clipped = false;
            let ancestor = chip.parentElement;
            while (ancestor && ancestor !== document.body) {
              const style = getComputedStyle(ancestor);
              if (/(hidden|clip)/u.test(style.overflowX + style.overflowY)) {
                const ancestorBox = box(ancestor);
                clipped =
                  chipBox.x < ancestorBox.x - 1 ||
                  chipBox.right > ancestorBox.right + 1 ||
                  chipBox.y < ancestorBox.y - 1 ||
                  chipBox.bottom > ancestorBox.bottom + 1;
                break;
              }
              ancestor = ancestor.parentElement;
            }
            const fieldBox = field ? box(field) : null;
            return {
              path: location.pathname,
              label: chip.textContent?.trim().replace(/\s+/gu, ' '),
              chip: chipBox,
              fieldTag: field?.tagName ?? null,
              fieldText: field?.textContent?.trim().slice(0, 40) ?? null,
              overlapsField: fieldBox ? intersects(chipBox, fieldBox) : false,
              clipped
            };
          });
        });
        console.log(`field chips at ${path}: ${JSON.stringify(report)}`);
        expect(report.length, 'the editor shows field chips').toBeGreaterThan(
          0
        );
        for (const entry of report) {
          expect(
            entry.overlapsField,
            `chip "${entry.label}" covers its field text on ${entry.path}: ${JSON.stringify(entry)}`
          ).toBe(false);
          expect(
            entry.clipped,
            `chip "${entry.label}" is clipped on ${entry.path}: ${JSON.stringify(entry)}`
          ).toBe(false);
        }
      }

      // The focused text field's counter is a chip too: it must not cover
      // the link under the line it counts. The hero clips a decoration that
      // hangs over its edge, as a site's own design may.
      await page.goto('/en?edit=1');
      await page.addStyleTag({
        content:
          ".hero::after{content:'';position:absolute;right:-8rem;width:16rem;height:1rem}"
      });
      await page
        .getByRole('textbox', {
          name: 'Line below the introduction',
          exact: true
        })
        .click();
      const heroScroll = await page.locator('.hero').evaluate((element) => {
        const overflowing = element.scrollWidth > element.clientWidth;
        element.scrollLeft = 100;
        const scrolled = element.scrollLeft;
        element.scrollLeft = 0;
        return { overflowing, scrolled };
      });
      expect(
        heroScroll.overflowing,
        'the hero decoration overflows its box'
      ).toBe(true);
      expect(
        heroScroll.scrolled,
        'focusing a hero field cannot scroll the hero'
      ).toBe(0);
      const counter = page.locator('.cms-edit-counter');
      await expect(counter).toBeVisible();
      const counterReport = await page.evaluate(() => {
        const counterElement = document.querySelector('.cms-edit-counter');
        const following = document.querySelector('.hero-cta');
        if (!counterElement || !following) return null;
        const counterRect = counterElement.getBoundingClientRect();
        const followingRect = following.getBoundingClientRect();
        const overlaps =
          counterRect.x < followingRect.right - 1 &&
          counterRect.right > followingRect.x + 1 &&
          counterRect.y < followingRect.bottom - 1 &&
          counterRect.bottom > followingRect.y + 1;
        let clipped = false;
        let ancestor = counterElement.parentElement;
        while (ancestor && ancestor !== document.body) {
          const style = getComputedStyle(ancestor);
          if (/(hidden|clip)/u.test(style.overflowX + style.overflowY)) {
            const box = ancestor.getBoundingClientRect();
            clipped =
              counterRect.x < box.x - 1 ||
              counterRect.right > box.right + 1 ||
              counterRect.y < box.y - 1 ||
              counterRect.bottom > box.bottom + 1;
            break;
          }
          ancestor = ancestor.parentElement;
        }
        return {
          counter: {
            x: counterRect.x,
            y: counterRect.y,
            right: counterRect.right,
            bottom: counterRect.bottom
          },
          following: {
            x: followingRect.x,
            y: followingRect.y,
            right: followingRect.right,
            bottom: followingRect.bottom
          },
          overlaps,
          clipped
        };
      });
      console.log(`field counter: ${JSON.stringify(counterReport)}`);
      expect(counterReport, 'counter and link boxes').not.toBeNull();
      expect(
        counterReport!.overlaps,
        'the counter covers no following text'
      ).toBe(false);
      expect(counterReport!.clipped, 'the counter is not clipped').toBe(false);
    });
  });

  test('dark theme: editor dialog fields keep AA contrast', async ({
    browser
  }) => {
    await withSignedInPage(browser, async (page) => {
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.goto(`/en/${PAGE_SLUG}?edit=1`);
      await editorReady(page);
      await page
        .getByRole('button', { name: /Hero image/u })
        .first()
        .click();
      const dialog = page.getByRole('dialog', { name: 'Hero image' });
      const input = dialog.getByLabel('Image description', { exact: true });
      await expect(input).toBeVisible();
      const ratio = await input.evaluate((element) => {
        const parse = (value: string) => {
          const channels = /[\d.]+/gu.exec(value)?.[0]
            ? value
                .replace(/[^\d.,]/gu, '')
                .split(',')
                .map(Number)
            : [];
          return channels.slice(0, 3);
        };
        const luminance = (channels: number[]) => {
          const linear = channels.map((channel) => {
            const s = channel / 255;
            return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
        };
        const style = getComputedStyle(element);
        const foreground = luminance(parse(style.color));
        const background = luminance(parse(style.backgroundColor));
        const [hi, lo] = [foreground, background].sort((a, b) => b - a);
        return (hi + 0.05) / (lo + 0.05);
      });
      expect(
        ratio,
        'dialog input text meets 4.5:1 in the dark theme'
      ).toBeGreaterThanOrEqual(4.5);
    });
  });

  test('dark theme: public page text keeps AA contrast', async ({
    browser
  }) => {
    const context = await browser.newContext({ colorScheme: 'dark' });
    try {
      const page = await context.newPage();
      const pairs = [
        ['/en/features', '.feature-card:nth-child(1) p'],
        ['/en/features', '.feature-card:nth-child(1) .feature-number'],
        ['/en/features', '.feature-card:nth-child(2) h2'],
        ['/en/features', '.feature-card:nth-child(2) p'],
        ['/en/features', '.feature-card:nth-child(3) h2'],
        ['/en/features', '.feature-card:nth-child(3) p'],
        ['/en/features', '.call-to-action h2'],
        ['/en/features', '.call-to-action p'],
        ['/en/features', '.call-to-action a'],
        ['/en', '.body-copy p'],
        ['/en', '.site-footer p'],
        ['/en', '.language-nav a'],
        ['/en/privacy', '.body-copy p']
      ] as const;
      for (const [route, selector] of pairs) {
        await page.goto(route);
        const ratio = await page.evaluate((target) => {
          const element = document.querySelector(target);
          if (!element) return null;
          const parse = (value: string) => {
            const match = /rgba?\(([^)]+)\)/u.exec(value);
            if (!match) return null;
            const [red, green, blue, alpha = 1] = match[1]
              .split(/[ ,/]+/u)
              .filter(Boolean)
              .map(Number);
            return { red, green, blue, alpha };
          };
          const foreground = parse(getComputedStyle(element).color);
          if (!foreground) return null;
          const layers: NonNullable<ReturnType<typeof parse>>[] = [];
          for (
            let node: Element | null = element;
            node;
            node = node.parentElement
          ) {
            // A background image paints above its element's colour and this
            // check cannot measure it.
            if (getComputedStyle(node).backgroundImage !== 'none') return null;
            const layer = parse(getComputedStyle(node).backgroundColor);
            if (layer && layer.alpha > 0) layers.push(layer);
            if (layer && layer.alpha >= 1) break;
          }
          const composite = (
            top: NonNullable<ReturnType<typeof parse>>,
            bottom: { red: number; green: number; blue: number }
          ) => ({
            red: top.red * top.alpha + bottom.red * (1 - top.alpha),
            green: top.green * top.alpha + bottom.green * (1 - top.alpha),
            blue: top.blue * top.alpha + bottom.blue * (1 - top.alpha)
          });
          let solid = { red: 255, green: 255, blue: 255 };
          for (const layer of layers.reverse()) solid = composite(layer, solid);
          const text = composite(foreground, solid);
          const luminance = (color: typeof solid) => {
            const linear = (channel: number) => {
              const value = channel / 255;
              return value <= 0.04045
                ? value / 12.92
                : ((value + 0.055) / 1.055) ** 2.4;
            };
            return (
              0.2126 * linear(color.red) +
              0.7152 * linear(color.green) +
              0.0722 * linear(color.blue)
            );
          };
          const [lighter, darker] = [luminance(text), luminance(solid)].sort(
            (left, right) => right - left
          );
          return (lighter + 0.05) / (darker + 0.05);
        }, selector);
        expect(
          ratio,
          `${selector} has a measurable background on ${route}`
        ).not.toBeNull();
        expect(
          ratio!,
          `${selector} meets AA on ${route} in the dark theme`
        ).toBeGreaterThanOrEqual(4.5);
      }
    } finally {
      await context.close();
    }
  });

  test("a site's own rules leave the editor's controls alone", async ({
    browser
  }) => {
    await withSignedInPage(browser, async (page) => {
      await page.goto('/en?edit=1');
      await page
        .getByRole('button', { name: 'Add block', exact: true })
        .first()
        .click();
      await expect(page.locator('.element-palette')).toBeVisible();
      const appearance = () =>
        page.locator('[data-cms-ui]').evaluateAll((roots) =>
          roots
            .flatMap((root) => [
              root,
              ...root.querySelectorAll('button, a, input, h2, h3, p, svg')
            ])
            .filter((element) => element.getClientRects().length > 0)
            .map((element) => {
              const style = getComputedStyle(element);
              return [
                element.className.toString(),
                style.fontFamily,
                style.fontSize,
                style.textTransform,
                style.letterSpacing,
                style.color,
                style.backgroundColor,
                style.padding,
                style.margin,
                style.borderWidth,
                ...(element.tagName === 'svg'
                  ? [style.width, style.height]
                  : [])
              ].join(' | ');
            })
        );
      const before = await appearance();
      expect(before.length).toBeGreaterThan(30);
      await page.addStyleTag({
        content: `
          button, .hero button, .page-main button, .hero a {
            padding: 1rem 2rem; border: 3px solid; background: #e2e2e2;
            color: #b00020; font: 1.4rem Georgia; text-transform: uppercase;
            letter-spacing: 0.1em }
          h2, h3, p, .page-main p { font: 2rem Georgia; margin: 2rem 0 }
          input { border: 0; padding: 0; font: 2rem Georgia }
          svg, .hero svg { width: 3rem; height: 3rem }`
      });
      await expect(page.locator('.hero .hero-note')).toHaveCSS(
        'font-family',
        'Georgia'
      );
      expect(await appearance()).toEqual(before);
    });
  });

  test('empty body shows a placeholder until text is typed', async ({
    browser
  }) => {
    await withSignedInPage(browser, async (page) => {
      await gotoPages(page);
      await page
        .getByLabel('Page heading', { exact: true })
        .fill('Placeholder page');
      await page
        .getByLabel('Address after /en/', { exact: true })
        .fill('browser-suite-placeholder');
      await page
        .getByLabel('Introduction', { exact: true })
        .fill('Created to check the empty body placeholder.');
      await page
        .getByRole('button', { name: 'Create original draft', exact: true })
        .click();
      await expect(page).toHaveURL(/\/en\/browser-suite-placeholder\?edit=1$/u);

      const body = page
        .getByRole('group', { name: 'Page content' })
        .locator('[contenteditable="true"]');
      await expect(body).toBeVisible();
      await expect
        .poll(() => body.getAttribute('aria-placeholder'))
        .toBe('Start writing');
      await expect.poll(() => body.getAttribute('data-empty')).toBe('true');
      const pseudo = await body.evaluate(
        (element) => getComputedStyle(element, '::before').content
      );
      expect(pseudo).toContain('Start writing');

      await body.click();
      await page.keyboard.type('Now there is text.');
      await expect.poll(() => body.getAttribute('data-empty')).toBeNull();
      const after = await body.evaluate(
        (element) => getComputedStyle(element, '::before').content
      );
      expect(after).not.toContain('Start writing');
    });
  });

  test('inline toolbar stays by the selection inside a transformed ancestor', async ({
    browser
  }) => {
    await withSignedInPage(browser, async (page) => {
      await page.goto(`/en/${PAGE_SLUG}?edit=1`);
      await expect(
        page.getByLabel('Page heading', { exact: true })
      ).toBeVisible();
      // A transformed ancestor becomes the containing block for fixed
      // descendants; the toolbar must still sit by the selection.
      await page.addStyleTag({
        content: 'main { transform: translate(48px, 48px); }'
      });
      const body = page
        .getByRole('group', { name: 'Page content' })
        .locator('[contenteditable="true"]');
      await body.click();
      await selectRight(page, 5);
      await expectToolbarBySelection(page, 'after a click in the body');

      // A selection from the very end of one block into the next holds no
      // text in the first block. The toolbar belongs by the selected text,
      // not a line higher by the empty end of the block before it.
      const boundary = await body.evaluate((editable) => {
        const blocks = [
          ...editable.querySelectorAll<HTMLElement>(
            'p, h1, h2, h3, h4, h5, h6, li, pre'
          )
        ].filter((block) => !block.querySelector('p, li'));
        const index = blocks.findIndex(
          (block, position) =>
            (blocks[position + 1]?.textContent ?? '').trim().length >= 5 &&
            block.getBoundingClientRect().bottom <=
              blocks[position + 1]!.getBoundingClientRect().top
        );
        if (index < 0) return null;
        const block = blocks[index]!;
        const range = document.createRange();
        range.selectNodeContents(block);
        range.collapse(false);
        const selection = window.getSelection()!;
        selection.removeAllRanges();
        selection.addRange(range);
        return index;
      });
      expect(boundary, 'a block followed by a block with text').not.toBeNull();
      await nextFrames(page);
      await selectRight(page, 5);
      await expectToolbarBySelection(page, 'across a block boundary');
    });
  });

  test('eyebrow edits in the frontend editor and survives a reload', async ({
    browser
  }) => {
    await withSignedInPage(browser, async (page) => {
      await page.goto(`/en/${PAGE_SLUG}?edit=1`);
      await editorReady(page);

      // The hero renders the page-introduction surface's label, so the
      // core page field is not offered a second time.
      await editingToolbar(page)
        .getByRole('button', { name: /More fields/u })
        .click();
      const panel = page.getByRole('complementary', {
        name: 'More fields',
        exact: true
      });
      await expect(
        panel.getByLabel('Label above the heading', { exact: true })
      ).toHaveCount(0);
      await panel.getByRole('button', { name: 'Close', exact: true }).click();
      await expect(panel).toBeHidden();

      const eyebrowText = 'Calm label from the browser suite';
      const saved = page.waitForResponse(
        (response) =>
          response.request().method() === 'PATCH' &&
          (response.request().postData() ?? '').includes(eyebrowText),
        { timeout: 30_000 }
      );
      const eyebrow = page.locator('.hero .hero-note').getByRole('textbox', {
        name: 'Line below the introduction',
        exact: true
      });
      await eyebrow.click();
      await eyebrow.fill(eyebrowText);
      await page.getByLabel('Page heading', { exact: true }).click();
      const response = await saved;
      expect(response.ok(), 'the save carrying the eyebrow succeeded').toBe(
        true
      );

      await page.reload();
      await expect(page.locator('.hero .hero-note')).toContainText(eyebrowText);
    });
  });

  test('200% zoom: no sideways scroll and the save button is reachable', async ({
    browser
  }) => {
    await withSignedInPage(browser, async (page) => {
      // Half the 1280 px width is the 200% zoom size at this scale.
      await page.setViewportSize({ width: 640, height: 400 });
      const noSidewaysScroll = () =>
        page.evaluate(() => {
          const root = document.documentElement;
          return root.scrollWidth <= window.innerWidth + 1;
        });

      await page.goto('/admin');
      await expect(
        page.getByRole('heading', { name: 'Dashboard', exact: true })
      ).toBeVisible();
      await expect.poll(noSidewaysScroll).toBe(true);

      await page.goto(`/en/${PAGE_SLUG}?edit=1`);
      await expect(
        page.getByLabel('Page heading', { exact: true })
      ).toBeVisible();
      await expect.poll(noSidewaysScroll).toBe(true);

      const save = editingToolbar(page).getByRole('button', {
        name: 'Save draft',
        exact: true
      });
      await save.scrollIntoViewIfNeeded();
      await expect(save).toBeVisible();
      const box = await save.boundingBox();
      expect(box, 'the save button has a box').not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(401);
    });
  });

  test('keyboard: Tab reaches save then publish, every stop shows focus', async ({
    browser
  }) => {
    await withSignedInPage(browser, async (page) => {
      await page.goto(`/en/${PAGE_SLUG}?edit=1`);
      await expect(
        page.getByLabel('Page heading', { exact: true })
      ).toBeVisible();
      await expect(editingToolbar(page)).toBeVisible();

      let saveAt = -1;
      let publishAt = -1;
      const withoutIndicator: string[] = [];
      for (let step = 1; step <= 400 && publishAt < 0; step += 1) {
        await page.keyboard.press('Tab');
        const info = await page.evaluate(() => {
          const element = document.activeElement;
          if (!(element instanceof HTMLElement) || element === document.body)
            return null;
          const outline = () => {
            const style = getComputedStyle(element);
            return [
              style.outlineStyle,
              style.outlineWidth,
              style.outlineColor,
              style.boxShadow
            ].join('|');
          };
          const focused = outline();
          element.blur();
          const unfocused = outline();
          element.focus();
          return {
            focused,
            unfocused,
            label:
              element.getAttribute('aria-label') ??
              element.textContent?.trim().replace(/\s+/gu, ' ').slice(0, 60) ??
              element.tagName,
            text: element.textContent?.trim() ?? ''
          };
        });
        if (!info) continue;
        if (info.focused === info.unfocused)
          withoutIndicator.push(
            `${step}: ${info.label || info.text || 'element'}`
          );
        if (saveAt < 0 && info.text === 'Save draft') saveAt = step;
        else if (publishAt < 0 && info.text === 'Publish') publishAt = step;
      }
      expect(saveAt, 'Tab reaches the save button').toBeGreaterThan(0);
      expect(
        publishAt,
        'Tab reaches the publish button after save'
      ).toBeGreaterThan(saveAt);
      expect(
        withoutIndicator,
        'every focused control shows a focus indicator'
      ).toEqual([]);
    });
  });

  test('Polish interface: dashboard heading and editor save button', async ({
    browser
  }) => {
    await withSignedInPage(browser, async (page) => {
      await page.goto('/admin');
      await page
        .getByLabel('Interface language', { exact: true })
        .selectOption('pl');
      await expect(
        page.getByRole('heading', { name: 'Pulpit', exact: true })
      ).toBeVisible();

      await page.goto(`/en/${PAGE_SLUG}?edit=1`);
      // Not scoped through editingToolbar(): the toolbar itself is
      // labelled in Polish by now ("Przyciski edycji").
      await expect(
        page.getByRole('button', {
          name: 'Zapisz wersję roboczą',
          exact: true
        })
      ).toBeVisible();
    });
  });

  test('data block: renders publicly and is placed through its form on a restricted page', async ({
    browser
  }) => {
    await withSignedInPage(browser, async (page) => {
      await test.step('the seeded call to action renders with the site component', async () => {
        await page.goto('/en/features');
        const block = page.locator('aside.call-to-action');
        await expect(
          block.getByRole('heading', { name: 'Try it with one team' })
        ).toBeVisible();
        await expect(
          block.getByRole('link', { name: /Start from the overview/u })
        ).toHaveAttribute('href', '/en');
      });

      await test.step('the feature page offers only its three allowed blocks', async () => {
        await page.goto('/en/features?edit=1');
        await editorReady(page);
        await editingToolbar(page)
          .getByRole('button', { name: 'Add block', exact: true })
          .click();
        const palette = page.getByRole('complementary', { name: 'Add block' });
        await expect(palette).toBeVisible();
        for (const allowed of [
          /^Paragraph/u,
          /^Heading 2/u,
          /^Call to action/u
        ]) {
          await expect(
            palette.getByRole('button', { name: allowed })
          ).toBeVisible();
        }
        for (const refused of [/^Bulleted list/u, /^Table/u, /^Heading 3/u]) {
          await expect(
            palette.getByRole('button', { name: refused })
          ).toHaveCount(0);
        }
        await palette.getByRole('button', { name: /^Call to action/u }).click();
      });

      await test.step('the form shows errors beside the fields, then places the block', async () => {
        const dialog = page.getByRole('dialog', { name: 'Call to action' });
        await expect(dialog).toBeVisible();
        await dialog.getByRole('button', { name: 'Place section' }).click();
        await expect(
          dialog.getByText('This field is required: Heading.')
        ).toBeVisible();
        await dialog
          .getByLabel('Heading', { exact: true })
          .fill('Placed by the browser suite');
        await dialog
          .getByLabel('Destination', { exact: true })
          .fill('/en/privacy');
        await dialog
          .getByLabel('Link label', { exact: true })
          .fill('Read the privacy notes');
        await dialog.getByRole('button', { name: 'Place section' }).click();
        await expect(dialog).toBeHidden();
        const body = page.getByRole('group', { name: 'Page content' });
        // The preview is inert, so it is found by its text, not its role.
        await expect(
          body.getByText('Placed by the browser suite', { exact: true })
        ).toBeVisible();
      });

      await test.step('the draft saves and keeps the block after a reload', async () => {
        const saved = page.waitForResponse(
          (response) =>
            response.request().method() === 'PATCH' &&
            (response.request().postData() ?? '').includes(
              'Placed by the browser suite'
            ),
          { timeout: 30_000 }
        );
        await editingToolbar(page)
          .getByRole('button', { name: 'Save draft', exact: true })
          .click();
        const response = await saved;
        expect(
          response.ok(),
          'the save carrying the data block succeeded'
        ).toBe(true);
        // Read before the reload, which discards the response body.
        const { lockVersion } = (await response.json()) as {
          lockVersion: number;
        };
        await page.reload();
        await expect(
          page
            .getByRole('group', { name: 'Page content' })
            .getByText('Placed by the browser suite', { exact: true })
        ).toBeVisible();

        // The API refuses a fourth block kind on the same page, as the
        // palette does: replay the editor's save with a heading 3 added.
        const request = response.request();
        const input = JSON.parse(request.postData() ?? '{}') as {
          bodyHtml: string;
          lockVersion: number;
        };
        const refused = await page.request.patch(request.url(), {
          headers: { origin: new URL(request.url()).origin },
          data: {
            ...input,
            bodyHtml: `${input.bodyHtml}<h3>Not allowed here</h3>`,
            lockVersion
          }
        });
        expect(refused.status(), 'the API refuses a fourth block kind').toBe(
          400
        );
        expect(await refused.json()).toMatchObject({
          code: 'page.blocks_invalid',
          blockIssues: [
            expect.objectContaining({
              code: 'block_not_allowed',
              kind: 'heading-3'
            })
          ]
        });
      });

      await test.step('a double-click on its lower half updates the block', async () => {
        await editorReady(page);
        const body = page.getByRole('group', { name: 'Page content' });
        const blocks = body.locator('.editor-data-block');
        const count = await blocks.count();
        const placed = blocks.filter({
          hasText: 'Placed by the browser suite'
        });
        // Clear of the editing toolbar at the bottom of the window.
        await placed.evaluate((block) =>
          block.scrollIntoView({ block: 'center' })
        );
        const box = await placed.boundingBox();
        if (!box) throw new Error('The placed block has no box.');
        await page.mouse.dblclick(
          box.x + box.width / 2,
          box.y + box.height * 0.9
        );
        const dialog = page.getByRole('dialog', { name: 'Call to action' });
        await dialog
          .getByLabel('Heading', { exact: true })
          .fill('Updated by a double-click');
        await dialog.getByRole('button', { name: 'Update section' }).click();
        await expect(dialog).toBeHidden();
        await expect(
          body.getByText('Updated by a double-click', { exact: true })
        ).toBeVisible();
        await expect(blocks).toHaveCount(count);
        await expect(placed).toHaveCount(0);
      });
    });
  });

  test('collections: a post is written, points onward and is published', async ({
    browser
  }) => {
    const title = 'Browser suite post about collections';
    const summary = 'Written in the collection editor by the browser suite.';
    const body = 'The body of a post the browser suite published.';
    await withSignedInPage(browser, async (page) => {
      await test.step('the posts screen lists the collection', async () => {
        await page.goto('/admin/collections/posts');
        await expect(
          page.getByRole('heading', { level: 1, name: 'Posts', exact: true })
        ).toBeVisible();
        await expectNoSeriousAxe(page, 'collection-list');
      });

      let readNext = { value: '', title: '' };
      await test.step('a new post is created by its first save', async () => {
        await page.getByRole('link', { name: 'New post', exact: true }).click();
        await page.getByLabel('Title', { exact: true }).fill(title);
        await page.getByLabel('Summary', { exact: true }).fill(summary);
        await page.getByLabel('Text', { exact: true }).click();
        await page.keyboard.type(body);
        const picker = page.getByLabel('Read next', { exact: true });
        await expect(picker).toBeEnabled();
        // The first published page; drafts carry a note after their title.
        const option = picker
          .locator('option[value^="page:"]:not(:has-text("not published"))')
          .first();
        readNext = {
          value: (await option.getAttribute('value')) ?? '',
          title: ((await option.textContent()) ?? '').trim()
        };
        expect(readNext.value, 'a published page is offered').not.toBe('');
        await picker.selectOption(readNext.value);
        await page
          .getByRole('button', { name: 'Save draft', exact: true })
          .click();
        await expect(page).toHaveURL(
          /\/admin\/collections\/posts\/[0-9a-f-]{36}$/u
        );
        await expect(
          page.getByRole('heading', { name: title, exact: true })
        ).toBeVisible();
        await expect(page.getByLabel('Read next', { exact: true })).toHaveValue(
          readNext.value
        );
        await expectNoSeriousAxe(page, 'collection-record');
      });

      await test.step('publishing puts it on the site with its onward link', async () => {
        await page
          .getByRole('button', { name: 'Publish', exact: true })
          .click();
        await expect(page.getByRole('status')).toHaveText('Published.');
        await page.goto('/en/posts');
        await page.getByRole('link', { name: title, exact: true }).click();
        await expect(
          page.getByRole('heading', { level: 1, name: title, exact: true })
        ).toBeVisible();
        await expect(page.getByText(body, { exact: true })).toBeVisible();
        await expect(
          page
            .locator('aside.post-read-next')
            .getByRole('link', { name: readNext.title, exact: true })
        ).toBeVisible();
        await expectNoSeriousAxe(page, 'collection-post');
        await page.goto('/en');
        await expect(
          page.getByRole('link', { name: title, exact: true })
        ).toBeVisible();
      });
    });
  });

  test('page kind: a profile-declared kind is chosen when creating a page', async ({
    browser
  }) => {
    await withSignedInPage(browser, async (page) => {
      await gotoPages(page);
      const kind = page.getByLabel('Kind of page', { exact: true });
      await expect(kind).toHaveValue('standard');
      await kind.selectOption({ label: 'Feature overview' });
      await expect(
        page.getByText(
          'A feature layout with numbered cards below the page copy, and no hero image.'
        )
      ).toBeVisible();
      await page
        .getByLabel('Page heading', { exact: true })
        .fill('Browser suite features');
      await page
        .getByLabel('Address after /en/', { exact: true })
        .fill(FEATURE_SLUG);
      await page
        .getByLabel('Introduction', { exact: true })
        .fill('A feature page created by the browser suite.');
      await page
        .getByRole('button', { name: 'Create original draft', exact: true })
        .click();
      await expect(page).toHaveURL(
        new RegExp(`/en/${FEATURE_SLUG}\\?edit=1$`, 'u')
      );
      // The feature profile has no hero, so the full editor offers none.
      await page.goto(`/admin/edit/en/${FEATURE_SLUG}`);
      await expect(
        page.getByLabel('Page heading', { exact: true })
      ).toBeVisible();
      await expect(
        page.getByRole('heading', { name: 'Hero image', exact: true })
      ).toHaveCount(0);
    });
  });

  test('page address: a live page moves and its old address redirects', async ({
    browser
  }) => {
    await withSignedInPage(browser, async (page) => {
      const acceptConfirm = (dialog: Dialog) => {
        void dialog.accept();
      };
      page.on('dialog', acceptConfirm);
      try {
        await page.goto(`/admin/edit/en/${PAGE_SLUG}`);
        const panel = page.getByRole('region', { name: 'Page address' });
        await expect(panel.getByText(`/en/${PAGE_SLUG}`)).toBeVisible();
        await panel
          .getByLabel('New address after /en/', { exact: true })
          .fill(MOVED_SLUG);
        await panel
          .getByRole('button', { name: 'Change address', exact: true })
          .click();
        await expect(page).toHaveURL(
          new RegExp(`/admin/edit/en/${MOVED_SLUG}\\?moved=redirected$`, 'u')
        );
        await expect(
          page.getByText(
            'The address changed. The old address now redirects here.'
          )
        ).toBeVisible();

        const old = await page.request.get(`/en/${PAGE_SLUG}`, {
          headers: { accept: 'text/html' },
          maxRedirects: 0
        });
        expect(old.status()).toBe(308);
        // Never cached, so moving the page back cannot leave a loop.
        expect(old.headers()['cache-control']).toBe('no-store');
        expect(new URL(old.headers().location ?? '', page.url()).pathname).toBe(
          `/en/${MOVED_SLUG}`
        );

        // Moving back removes the reverse redirect instead of looping.
        await page
          .getByRole('region', { name: 'Page address' })
          .getByLabel('New address after /en/', { exact: true })
          .fill(PAGE_SLUG);
        await page
          .getByRole('region', { name: 'Page address' })
          .getByRole('button', { name: 'Change address', exact: true })
          .click();
        await expect(page).toHaveURL(
          new RegExp(`/admin/edit/en/${PAGE_SLUG}\\?moved=redirected$`, 'u')
        );
        const restored = await page.request.get(`/en/${PAGE_SLUG}`, {
          headers: { accept: 'text/html' },
          maxRedirects: 0
        });
        expect(restored.status()).toBe(200);
      } finally {
        page.off('dialog', acceptConfirm);
      }
    });
  });

  test('scheduled publication: a publisher schedules and cancels', async ({
    browser
  }) => {
    await withSignedInPage(browser, async (page) => {
      const acceptConfirm = (dialog: Dialog) => {
        void dialog.accept();
      };
      page.on('dialog', acceptConfirm);
      try {
        await page.goto(`/admin/edit/en/${PAGE_SLUG}`);
        const panel = page.getByRole('region', {
          name: 'Scheduled publication'
        });
        await expect(panel.getByText('Not scheduled.')).toBeVisible();
        // datetime-local takes the browser's local time without a zone.
        const at = new Date(Date.now() + 2 * 60 * 60_000);
        const pad = (value: number) => String(value).padStart(2, '0');
        const local = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`;
        await panel
          .getByLabel('Publish at (your local time)', { exact: true })
          .fill(local);
        await panel
          .getByRole('button', { name: 'Schedule', exact: true })
          .click();
        await expect(
          panel.getByText('The saved draft is scheduled for publication.')
        ).toBeVisible();
        await expect(panel.getByText(/^Scheduled for /u)).toBeVisible();
        await expect(
          panel.getByRole('button', { name: 'Reschedule', exact: true })
        ).toBeVisible();

        await panel
          .getByRole('button', { name: 'Cancel schedule', exact: true })
          .click();
        await expect(
          panel.getByText('The scheduled publication was cancelled.')
        ).toBeVisible();
        await expect(panel.getByText('Not scheduled.')).toBeVisible();
      } finally {
        page.off('dialog', acceptConfirm);
      }
    });
  });

  test('languages: an administrator adds a draft language and fills its messages', async ({
    browser
  }) => {
    await withSignedInPage(browser, async (page) => {
      await page.goto('/admin/languages');
      await expect(
        page.getByRole('heading', { name: 'Website languages', exact: true })
      ).toBeVisible();
      const add = page.getByRole('region', { name: 'Add a language' });
      await add.getByLabel('Language code', { exact: true }).fill('fr');
      await add.getByLabel('Name in English', { exact: true }).fill('French');
      await add
        .getByLabel('Name in the language itself', { exact: true })
        .fill('Français');
      await add
        .getByLabel('Region for link previews', { exact: true })
        .fill('fr_FR');
      await add
        .getByRole('button', { name: 'Add as draft', exact: true })
        .click();
      await expect(
        page.getByText(
          'Language added as a draft. Complete its checklist before it goes live.'
        )
      ).toBeVisible();

      const french = page
        .getByRole('article')
        .filter({ has: page.getByRole('heading', { name: 'Français' }) });
      await expect(french.getByText('Draft', { exact: true })).toBeVisible();
      await expect(
        french.getByRole('button', { name: 'Make live', exact: true })
      ).toBeDisabled();

      await french
        .getByRole('link', { name: 'Edit interface messages', exact: true })
        .click();
      const messages = page.getByRole('region', {
        name: 'Interface messages: Français'
      });
      await expect(messages).toBeVisible();
      // Each message is labelled with the primary language's wording.
      await messages
        .getByLabel(/^Language\b/u)
        .first()
        .fill('Langue');
      await messages
        .getByRole('button', { name: 'Save interface messages', exact: true })
        .click();
      await expect(page.getByText('Interface messages saved.')).toBeVisible();
      await expect(
        page
          .getByRole('region', { name: 'Interface messages: Français' })
          .getByLabel(/^Language\b/u)
          .first()
      ).toHaveValue('Langue');
    });
  });

  // The unit and database tests call the auth handler directly, which is how
  // SvelteKit's origin check came to refuse every OAuth token request unseen.
  // This test is an agent: Node's fetch, no cookies and no Origin header.
  test('agent access: an OAuth client signs in, uses its token and signs out', async ({
    browser,
    baseURL
  }) => {
    const site = new URL(baseURL!).origin;
    const redirectUri = 'http://127.0.0.1:43117/callback';
    const resource = `${site}/api/mcp`;
    const verifier = randomBytes(32).toString('base64url');
    const metadata = (await (
      await fetch(`${site}/.well-known/oauth-authorization-server/api/auth`)
    ).json()) as Record<string, string>;

    const tokenRequest = async (fields: Record<string, string>) => {
      const response = await fetch(metadata.token_endpoint, {
        method: 'POST',
        body: new URLSearchParams({ resource, ...fields })
      });
      const body = await response.text();
      expect(response.status, body).toBe(200);
      return JSON.parse(body) as {
        access_token: string;
        refresh_token: string;
      };
    };
    const registration = await fetch(metadata.registration_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Browser suite agent',
        redirect_uris: [redirectUri],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none'
      })
    });
    expect(registration.ok).toBe(true);
    const { client_id: clientId } = (await registration.json()) as {
      client_id: string;
    };

    let code = '';
    await withSignedInPage(browser, async (page) => {
      await page.route(`${redirectUri}**`, (route) =>
        route.fulfill({ contentType: 'text/plain', body: 'Signed in' })
      );
      const authorize = new URL(metadata.authorization_endpoint);
      authorize.search = new URLSearchParams({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: 'content:read media:read offline_access',
        state: 'browser-suite',
        code_challenge: createHash('sha256')
          .update(verifier)
          .digest('base64url'),
        code_challenge_method: 'S256',
        resource
      }).toString();
      await page.goto(authorize.href);
      // The request, not the page: the client and the consent screen both
      // follow the redirect, so the first navigation is cancelled.
      const callback = page.waitForRequest((request) =>
        request.url().startsWith(redirectUri)
      );
      await page
        .getByRole('button', {
          name: 'Authorize selected permissions',
          exact: true
        })
        .click();
      code = new URL((await callback).url()).searchParams.get('code') ?? '';
    });
    expect(code).not.toBe('');

    const signedIn = await tokenRequest({
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri
    });
    const { access_token: accessToken, refresh_token: refreshToken } =
      await tokenRequest({
        grant_type: 'refresh_token',
        client_id: clientId,
        refresh_token: signedIn.refresh_token
      });

    const authorization = `Bearer ${accessToken}`;
    const media = await fetch(`${site}/api/v1/media`, {
      headers: { authorization }
    });
    expect(media.status, await media.text()).toBe(200);

    // A site may mount an upload endpoint for agents, which takes a multipart
    // form. The router answers it here, because this site mounts none; without
    // a token the same request is another site's form.
    const sendForm = async (headers: Record<string, string>) => {
      const body = new FormData();
      body.set('file', new File(['x'], 'upload.txt'));
      return (
        await fetch(`${site}/api/v1/media`, { method: 'POST', headers, body })
      ).status;
    };
    expect(await sendForm({ authorization })).toBe(405);
    expect(await sendForm({})).toBe(403);

    const revoked = await fetch(metadata.revocation_endpoint, {
      method: 'POST',
      body: new URLSearchParams({
        client_id: clientId,
        token: refreshToken,
        token_type_hint: 'refresh_token'
      })
    });
    expect(revoked.status, await revoked.text()).toBe(200);
    const afterRevocation = await fetch(metadata.token_endpoint, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: clientId,
        refresh_token: refreshToken,
        resource
      })
    });
    expect(afterRevocation.status).toBe(400);
  });

  test("another site's page cannot submit a form as the signed-in editor", async ({
    browser,
    baseURL
  }) => {
    await withSignedInPage(browser, async (page) => {
      await page.route('http://elsewhere.example/', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: `<form method="post" action="${baseURL}/admin/redirects?/create">
            <input name="fromPath" value="/en/forged"><input name="toPath" value="/en">
            <button>Submit</button></form>`
        })
      );
      await page.goto('http://elsewhere.example/');
      const answer = page.waitForResponse(
        (response) => response.request().method() === 'POST'
      );
      await page.getByRole('button', { name: 'Submit', exact: true }).click();
      const response = await answer;
      expect(response.status()).toBe(403);
      expect(await response.text()).toBe(
        'Cross-site POST form submissions are forbidden'
      );
      const forged = await page.request.get(`${baseURL}/en/forged`, {
        headers: { accept: 'text/html' },
        maxRedirects: 0
      });
      expect(forged.status()).toBe(404);
    });
  });

  test('Polish interface: a live page address refuses a redirect, and data blocks show their own label', async ({
    browser
  }) => {
    await withSignedInPage(browser, async (page) => {
      await page.goto('/admin');
      await page
        .getByLabel('Interface language', { exact: true })
        .selectOption('pl');
      // The choice is saved before the page changes language.
      await expect(
        page.getByRole('heading', { name: 'Pulpit', exact: true })
      ).toBeVisible();

      await test.step('the redirect screen refuses the address of a live page', async () => {
        await page.goto('/admin/redirects');
        const form = page.locator('form.redirect-form');
        await form.locator('input[name="fromPath"]').fill('/en/features');
        await form.locator('input[name="toPath"]').fill('/en/privacy');
        await form.getByRole('button').click();
        await expect(
          page.getByText(
            'Pod adresem /en/features działa opublikowana strona, którą to przekierowanie by zasłoniło.',
            { exact: false }
          )
        ).toBeVisible();
        const live = await page.request.get('/en/features', {
          headers: { accept: 'text/html' },
          maxRedirects: 0
        });
        expect(live.status()).toBe(200);
      });

      await test.step('the palette names the call to action in Polish', async () => {
        await page.goto('/en/features?edit=1');
        await page
          .getByRole('button', { name: 'Dodaj blok', exact: true })
          .first()
          .click();
        const palette = page.getByRole('complementary', { name: 'Dodaj blok' });
        await expect(
          palette.getByRole('button', { name: /^Wezwanie do działania/u })
        ).toBeVisible();
        await expect(
          palette.getByRole('button', { name: /^Call to action/u })
        ).toHaveCount(0);
      });
    });
  });
});
