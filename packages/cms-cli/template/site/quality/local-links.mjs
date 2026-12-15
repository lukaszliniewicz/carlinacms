import path from 'node:path';
import { access } from 'node:fs/promises';

/** Collect ordinary inline and reference Markdown file targets outside code fences.
 * External URLs and anchors are deliberately not validated here.
 * @param {string} source
 */
export function localLinkTargets(source) {
  const targets = [];
  let fence = null;
  for (const [index, line] of source.split(/\r?\n/u).entries()) {
    const marker = /^\s{0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
    if (marker) {
      if (fence === null) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length)
        fence = null;
      continue;
    }
    if (fence !== null) continue;
    const text = line.replace(/`[^`]*`/gu, '');
    const links = [
      ...text.matchAll(
        /!?\[[^\]\n]*\]\(\s*(<[^>]+>|[^\s)]+)(?:\s+["'][^"']*["'])?\s*\)/gu
      )
    ];
    const reference = /^\s{0,3}\[[^\]]+\]:\s*(<[^>]+>|\S+)/u.exec(text);
    const values = links.map((match) => match[1]);
    if (reference) values.push(reference[1]);
    for (const value of values) {
      const target = value.replace(/^<|>$/gu, '').split(/[?#]/u)[0];
      if (
        !target ||
        target.startsWith('/') ||
        /^[a-z][a-z0-9+.-]*:/iu.test(target)
      )
        continue;
      targets.push({ target, line: index + 1 });
    }
  }
  return targets;
}

/** @param {string} file @param {string} source @param {string} root */
export async function checkLocalLinks(file, source, root) {
  const findings = [];
  for (const { target, line } of localLinkTargets(source)) {
    let decoded;
    try {
      decoded = decodeURIComponent(target);
    } catch {
      decoded = target;
    }
    const resolved = path.resolve(root, path.dirname(file), decoded);
    const relative = path.relative(root, resolved);
    // Operational links to another checkout are outside this repository gate.
    if (
      relative === '..' ||
      relative.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relative)
    )
      continue;
    try {
      await access(resolved);
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
      findings.push({
        path: file,
        rule: 'local-file-link',
        message: `Missing local target: ${target}`,
        line
      });
    }
  }
  return findings;
}
