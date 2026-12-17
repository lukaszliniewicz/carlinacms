// Checks content/*.json without a build or a database: the shape of every
// file, the rules between them (slugs, translations, navigation, media, alt
// text, redirects) and each media file against its SHA-256 in media.json.
// Run it with `pnpm content:verify` after every content edit.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { SiteContentError } from '@carlinacms/sveltekit/server/content/site-content';
import { mediaManifestFormatProblem } from '@carlinacms/sveltekit/server/media-manifest';

const mediaRoot = path.resolve('content/media');

async function verify(): Promise<string[]> {
  let content: typeof import('../src/lib/site/content').siteContent;
  try {
    ({ siteContent: content } = await import('../src/lib/site/content'));
  } catch (cause) {
    if (cause instanceof SiteContentError) {
      return cause.problems.map(
        (problem) => `${problem.path}: ${problem.message}`
      );
    }
    throw cause;
  }
  const problems: string[] = [];
  // The full tier's import is stricter than the pages need (media types,
  // usages); check it here rather than halfway through setup.
  const importProblem = mediaManifestFormatProblem(
    JSON.parse(await readFile('content/media.json', 'utf8'))
  );
  if (importProblem) {
    problems.push(
      `media.json: pnpm media:manifest would refuse it (${importProblem}).`
    );
  }
  for (const asset of content.media) {
    const file = path.resolve(mediaRoot, ...asset.file.split('/'));
    if (!file.startsWith(mediaRoot + path.sep)) {
      problems.push(
        `media.json: ${asset.key}: the file is outside content/media.`
      );
      continue;
    }
    let bytes: Buffer;
    try {
      bytes = await readFile(file);
    } catch {
      problems.push(
        `media.json: ${asset.key}: content/media/${asset.file} is missing.`
      );
      continue;
    }
    const digest = createHash('sha256').update(bytes).digest('hex');
    if (digest !== asset.sha256.toLowerCase()) {
      problems.push(
        `media.json: ${asset.key}: the SHA-256 of content/media/${asset.file} is ${digest}.`
      );
    }
  }
  return problems;
}

const problems = await verify();
if (problems.length) {
  console.error(
    `content/ has ${problems.length} problem${problems.length === 1 ? '' : 's'}:`
  );
  for (const problem of problems) console.error(`- ${problem}`);
  process.exitCode = 1;
} else {
  console.log('content/ is valid.');
}
