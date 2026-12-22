import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

async function pathExists(target) {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

// A version or range that admits one major only: `3.5.3`, `^3.5.3`, `~3.5`, `3.x`.
const SINGLE_MAJOR_RANGE =
  /^(?:[\^~=]|v)?(\d+)(?:\.(?:\d+|[xX*])){0,2}(?:-[\w.]+)?$/u;

/**
 * The site's SvelteKit major: the one its manifest declares, since that is
 * what `--apply` installs, and otherwise its installed copy. Only a
 * declaration whose every `||` alternative admits one and the same major
 * decides: `^2.70.1 || ^3`, `<3` or `>=2` defer to the installed copy, and
 * with nothing installed there is no answer.
 */
export async function svelteKitMajor(manifest, projectDirectory) {
  const declared = ['dependencies', 'devDependencies', 'peerDependencies']
    .map((section) => manifest[section]?.['@sveltejs/kit'])
    .find(Boolean);
  const alternatives = String(declared ?? '')
    .split('||')
    .map((range) => range.trim().match(SINGLE_MAJOR_RANGE));
  const majors = new Set(
    alternatives.filter(Boolean).map((match) => Number(match[1]))
  );
  if (alternatives.every(Boolean) && majors.size === 1) {
    return [...majors][0];
  }
  return installedSvelteKitMajor(projectDirectory);
}

/** The major of the site's installed SvelteKit, if one is installed. */
export async function installedSvelteKitMajor(projectDirectory) {
  const installed = path.join(
    projectDirectory,
    'node_modules',
    '@sveltejs',
    'kit',
    'package.json'
  );
  if (await pathExists(installed)) {
    const version = JSON.parse(await readFile(installed, 'utf8')).version;
    const major = Number.parseInt(String(version).split('.')[0], 10);
    if (Number.isInteger(major)) return major;
  }
  return undefined;
}
