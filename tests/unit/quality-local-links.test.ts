import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkLocalLinks,
  localLinkTargets
} from '../../quality/local-links.mjs';

describe('repository Markdown file links', () => {
  it('checks inline/reference/image targets while ignoring code, URLs and fragments', () => {
    const source = [
      '[Guide](guide.md#section) ![Figure](images/a.png)',
      '[Reference]: <file with spaces.md> "Title"',
      '[Web](https://example.test) [Mail](mailto:editor@example.test) [Anchor](#section)',
      '`[example](missing.md)`',
      '```md',
      '[code example](missing.md)',
      '```',
      '[Query](guide.md?view=1)'
    ].join('\n');
    expect(
      localLinkTargets(source).map(({ target }: { target: string }) => target)
    ).toEqual(['guide.md', 'images/a.png', 'file with spaces.md', 'guide.md']);
  });

  it('resolves links from the document directory and reports a missing file', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'carlinacms-links-test-'));
    try {
      await mkdir(path.join(root, 'docs'));
      await writeFile(path.join(root, 'README.md'), 'Readme');
      await writeFile(path.join(root, 'docs', 'guide with spaces.md'), 'Guide');
      expect(
        await checkLocalLinks(
          'docs/index.md',
          [
            '[Root](../README.md)',
            '[Encoded](guide%20with%20spaces.md)',
            '[Missing](missing.md)',
            '[Other checkout](../../another/README.md)'
          ].join('\n'),
          root
        )
      ).toEqual([
        {
          path: 'docs/index.md',
          rule: 'local-file-link',
          message: 'Missing local target: missing.md',
          line: 3
        }
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
