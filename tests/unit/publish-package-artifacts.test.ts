import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import {
  archiveSetDigest,
  publishArchives,
  verifyArchiveSet
} from '../../scripts/publish-package-artifacts.mjs';

const execute = promisify(execFile);
const commit = 'a'.repeat(40);
const registry = 'https://registry.npmjs.org';
const packages = [
  { name: '@carlinacms/core', version: '1.2.3' },
  { name: '@carlinacms/media', version: '1.2.3' }
];
const directories: string[] = [];

function sha256(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}

function integrity(bytes: Buffer) {
  return `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
}

const rekorConflict = {
  ok: false as const,
  stdout: '',
  stderr:
    'npm error code TLOG_CREATE_ENTRY_ERROR\n' +
    'npm error TLOG_CREATE_ENTRY_ERROR error creating tlog entry - (409) ' +
    'an equivalent entry already exists in the transparency log\n'
};

/** Builds one tar stream; gzip level is the only thing a Node change varies. */
async function pack(
  scratch: string,
  item: { name: string; version: string },
  level: 1 | 9
) {
  const source = path.join(scratch, `${item.name.replace('/', '-')}-src`);
  await mkdir(path.join(source, 'package'), { recursive: true });
  await writeFile(
    path.join(source, 'package', 'package.json'),
    JSON.stringify({
      ...item,
      publishConfig: { access: 'public' }
    })
  );
  await writeFile(
    path.join(source, 'package', 'index.js'),
    'export {};\n'.repeat(400)
  );
  const tarPath = `${source}.tar`;
  await execute('tar', [
    '--sort=name',
    '--mtime=@0',
    '--owner=0',
    '--group=0',
    '-cf',
    tarPath,
    '-C',
    source,
    'package'
  ]);
  const { stdout } = await execute('gzip', ['-n', `-${level}`, '-c', tarPath], {
    encoding: 'buffer',
    maxBuffer: 16 * 1024 * 1024
  });
  return Buffer.from(stdout);
}

async function createArchiveSet() {
  const root = await mkdtemp(path.join(tmpdir(), 'carlinacms-publish-test-'));
  directories.push(root);
  const directory = path.join(root, 'packages');
  await mkdir(directory);
  const entries = [];
  for (const item of packages) {
    const file = `${item.name.replace('@', '').replace('/', '-')}-${item.version}.tgz`;
    const bytes = await pack(root, item, 9);
    await writeFile(path.join(directory, file), bytes);
    entries.push({ ...item, file, sha256: sha256(bytes), files: 2 });
  }
  const manifest = {
    formatVersion: 1,
    release: '1.2.3',
    source: { commit, dirty: false },
    packages: entries
  };
  await writeFile(
    path.join(directory, 'manifest.json'),
    `${JSON.stringify(manifest)}\n`
  );
  return { root, directory, manifest, entries };
}

function verify(directory: string, options = {}) {
  return verifyArchiveSet(directory, {
    sourceCommit: commit,
    expectedPackages: packages,
    ...options
  });
}

/** An in-memory registry that speaks just enough of `npm view` and `npm publish`. */
function fakeRegistry(
  initial: Record<string, string> = {},
  behaviour: {
    storeAs?: (bytes: Buffer) => string;
    hiddenReads?: number;
    publishFailure?: (
      attempt: number,
      arguments_: string[]
    ) =>
      | { ok: false; stdout: string; stderr: string; message?: string }
      | undefined;
  } = {}
) {
  const stored = new Map(Object.entries(initial));
  const uploads: { file: string; sha256: string }[] = [];
  // Uploaded versions stay invisible for this many reads, as npmjs does
  // while it processes a new upload.
  const hidden = new Map<string, number>();
  let attempts = 0;
  const npm = async (arguments_: string[]) => {
    if (arguments_[0] === 'view') {
      const remaining = hidden.get(arguments_[1]) ?? 0;
      if (remaining > 0) hidden.set(arguments_[1], remaining - 1);
      const value = remaining > 0 ? undefined : stored.get(arguments_[1]);
      return value === undefined
        ? { ok: false, stdout: '{"error":{"code":"E404"}}', stderr: '' }
        : { ok: true, stdout: JSON.stringify(value) };
    }
    attempts += 1;
    const failure = behaviour.publishFailure?.(attempts, arguments_);
    if (failure) return failure;
    const file = arguments_[1];
    const bytes = await readFile(file);
    uploads.push({ file, sha256: sha256(bytes) });
    const manifest = JSON.parse(
      (
        await execute('tar', ['-xOf', file, 'package/package.json'], {
          encoding: 'utf8'
        })
      ).stdout
    );
    stored.set(
      `${manifest.name}@${manifest.version}`,
      behaviour.storeAs ? behaviour.storeAs(bytes) : integrity(bytes)
    );
    hidden.set(
      `${manifest.name}@${manifest.version}`,
      behaviour.hiddenReads ?? 0
    );
    return { ok: true, stdout: '' };
  };
  return {
    npm,
    stored,
    uploads,
    publishAttempts: () => attempts
  };
}

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((root) => rm(root, { recursive: true, force: true }))
  );
});

describe('publishing the verified package archives', () => {
  it('accepts the retained archive set and digests it like sha256sum', async () => {
    const { directory, entries } = await createArchiveSet();
    const verified = await verify(directory);

    expect(
      verified.archives.map((item: { file: string }) => item.file)
    ).toEqual(entries.map((item) => item.file));
    const lines = [...entries]
      .sort((a, b) => (a.file < b.file ? -1 : 1))
      .map((item) => `${item.sha256}  ${item.file}\n`)
      .join('');
    expect(verified.digest).toBe(
      createHash('sha256').update(lines).digest('hex')
    );
    expect(archiveSetDigest(entries)).toBe(verified.digest);
    expect(verified.registry).toBe(registry);
    await expect(
      verify(directory, { expectSetDigest: verified.digest })
    ).resolves.toBeDefined();
    await expect(
      verify(directory, { expectSetDigest: '0'.repeat(64) })
    ).rejects.toThrow(/archive set digest/);
  });

  it('rejects an archive with the same contents but different gzip bytes', async () => {
    // The 0.8.0 gap: a repack on another Node gzips the same tar differently.
    const { directory, entries } = await createArchiveSet();
    const repacked = await pack(path.dirname(directory), packages[0], 1);
    const original = await readFile(path.join(directory, entries[0].file));
    expect(repacked.equals(original)).toBe(false);
    await writeFile(path.join(directory, entries[0].file), repacked);

    await expect(verify(directory)).rejects.toThrow(
      /not the archive that was verified/
    );
  });

  it('rejects a manifest that does not match the source or the release train', async () => {
    const { directory, manifest } = await createArchiveSet();
    const manifestPath = path.join(directory, 'manifest.json');
    const write = (value: unknown) =>
      writeFile(manifestPath, `${JSON.stringify(value)}\n`);

    await expect(
      verify(directory, { sourceCommit: 'b'.repeat(40) })
    ).rejects.toThrow(/not from bbbb/);
    await write({ ...manifest, source: { commit, dirty: true } });
    await expect(verify(directory)).rejects.toThrow(/dirty/);
    await write({ ...manifest, packages: manifest.packages.slice(0, 1) });
    await expect(verify(directory)).rejects.toThrow(/not the release train/);
    await write(manifest);
    await expect(
      verify(directory, {
        expectedPackages: [
          { name: '@carlinacms/core', version: '1.2.4' },
          packages[1]
        ]
      })
    ).rejects.toThrow(/invalid or not at release/);
  });

  it('rejects an archive that is not the package the manifest names, or is unlisted', async () => {
    const { root, directory, manifest, entries } = await createArchiveSet();
    const wrong = await pack(
      root,
      { name: '@carlinacms/other', version: '1.2.3' },
      9
    );
    await writeFile(path.join(directory, entries[0].file), wrong);
    await writeFile(
      path.join(directory, 'manifest.json'),
      `${JSON.stringify({
        ...manifest,
        packages: [{ ...entries[0], sha256: sha256(wrong) }, entries[1]]
      })}\n`
    );
    await expect(verify(directory)).rejects.toThrow(
      /contains @carlinacms\/other/
    );

    const second = await createArchiveSet();
    await writeFile(
      path.join(second.directory, 'carlinacms-extra-1.2.3.tgz'),
      'x'
    );
    await expect(verify(second.directory)).rejects.toThrow(/does not list/);
  });

  it('uploads the verified files unchanged and confirms the stored bytes', async () => {
    const { directory } = await createArchiveSet();
    const verified = await verify(directory);
    const registryDouble = fakeRegistry();
    const lines: string[] = [];

    const result = await publishArchives(verified, {
      npm: registryDouble.npm,
      log: (line: string) => lines.push(line)
    });

    expect(result.published).toHaveLength(2);
    expect(registryDouble.uploads).toEqual(
      verified.archives.map((item: { path: string; sha256: string }) => ({
        file: item.path,
        sha256: item.sha256
      }))
    );
    for (const item of verified.archives) {
      expect(registryDouble.stored.get(`${item.name}@${item.version}`)).toBe(
        item.integrity
      );
    }
  });

  it('is idempotent for identical bytes and refuses different published bytes', async () => {
    const { directory } = await createArchiveSet();
    const verified = await verify(directory);
    const [first, second] = verified.archives;

    const partial = fakeRegistry({
      [`${first.name}@${first.version}`]: first.integrity
    });
    const result = await publishArchives(verified, {
      npm: partial.npm,
      log: () => undefined
    });
    expect(result.skipped).toEqual([`${first.name}@${first.version}`]);
    expect(partial.uploads.map((item) => item.file)).toEqual([second.path]);

    const repacked = fakeRegistry({
      [`${first.name}@${first.version}`]: 'sha512-different'
    });
    await expect(
      publishArchives(verified, { npm: repacked.npm, log: () => undefined })
    ).rejects.toThrow(/already on the registry with different bytes/);
    expect(repacked.uploads).toEqual([]);
  });

  it('counts an upload the registry already holds after a Rekor conflict', async () => {
    const { directory } = await createArchiveSet();
    const verified = await verify(directory);
    const [first, second] = verified.archives;
    const registryDouble = fakeRegistry(
      {},
      {
        publishFailure: (attempt) => {
          if (attempt !== 1) return undefined;
          // The failed upload had reached the registry before npm aborted on
          // the duplicate transparency-log entry.
          registryDouble.stored.set(
            `${first.name}@${first.version}`,
            first.integrity
          );
          return rekorConflict;
        }
      }
    );

    const result = await publishArchives(verified, {
      npm: registryDouble.npm,
      log: () => undefined
    });

    expect(result.published).toEqual([
      `${first.name}@${first.version}`,
      `${second.name}@${second.version}`
    ]);
    // The first archive needed one attempt, the second one; no retry.
    expect(registryDouble.publishAttempts()).toBe(2);
    expect(registryDouble.uploads.map((item) => item.file)).toEqual([
      second.path
    ]);
  });

  it('retries a Rekor conflict once when the version is not on the registry', async () => {
    const { directory } = await createArchiveSet();
    const verified = await verify(directory);
    const registryDouble = fakeRegistry(
      {},
      {
        publishFailure: (attempt) => (attempt === 1 ? rekorConflict : undefined)
      }
    );

    const result = await publishArchives(verified, {
      npm: registryDouble.npm,
      log: () => undefined
    });

    expect(result.published).toHaveLength(2);
    // First archive: failed attempt plus one retry; second archive: one try.
    expect(registryDouble.publishAttempts()).toBe(3);
    expect(registryDouble.uploads.map((item) => item.file)).toEqual(
      verified.archives.map((item: { path: string }) => item.path)
    );
  });

  it('rechecks the archive before retrying a Rekor conflict', async () => {
    const { directory } = await createArchiveSet();
    const verified = await verify(directory);
    const [first] = verified.archives;
    const registryDouble = fakeRegistry(
      {},
      {
        publishFailure: (attempt) => {
          if (attempt !== 1) return undefined;
          // The file changes while the first, failed upload is in flight.
          writeFileSync(first.path, 'tampered');
          return rekorConflict;
        }
      }
    );

    await expect(
      publishArchives(verified, {
        npm: registryDouble.npm,
        log: () => undefined
      })
    ).rejects.toThrow(/changed after verification/);
    expect(registryDouble.publishAttempts()).toBe(1);
    expect(registryDouble.uploads).toEqual([]);
  });

  it('does not retry a publish error that is not a Rekor conflict', async () => {
    const { directory } = await createArchiveSet();
    const verified = await verify(directory);
    const registryDouble = fakeRegistry(
      {},
      {
        publishFailure: () => ({
          ok: false,
          stdout: '',
          stderr: 'npm error code E403\nnpm error 403 Forbidden\n'
        })
      }
    );

    await expect(
      publishArchives(verified, {
        npm: registryDouble.npm,
        log: () => undefined
      })
    ).rejects.toThrow(/npm publish .* failed: npm error code E403/);
    expect(registryDouble.publishAttempts()).toBe(1);
    expect(registryDouble.uploads).toEqual([]);
  });

  it('fails when the registry stores different bytes than were uploaded', async () => {
    const { directory } = await createArchiveSet();
    const verified = await verify(directory);
    const rewriting = fakeRegistry({}, { storeAs: () => 'sha512-rewritten' });

    await expect(
      publishArchives(verified, { npm: rewriting.npm, log: () => undefined })
    ).rejects.toThrow(/registry reports sha512-rewritten/);
  });

  it('waits for uploads the registry is still processing', async () => {
    const { directory } = await createArchiveSet();
    const verified = await verify(directory);
    const slow = fakeRegistry({}, { hiddenReads: 3 });
    const sleeps: number[] = [];

    const result = await publishArchives(verified, {
      npm: slow.npm,
      log: () => undefined,
      wait: {
        attempts: 5,
        intervalMs: 10,
        sleep: async (ms: number) => {
          sleeps.push(ms);
        }
      }
    });

    expect(result.published).toHaveLength(2);
    expect(slow.uploads).toHaveLength(2);
    expect(sleeps.length).toBeGreaterThan(0);
  });

  it('fails when an accepted upload never appears', async () => {
    const { directory } = await createArchiveSet();
    const verified = await verify(directory);
    const stuck = fakeRegistry({}, { hiddenReads: 100 });

    await expect(
      publishArchives(verified, {
        npm: stuck.npm,
        log: () => undefined,
        wait: { attempts: 3, intervalMs: 10, sleep: async () => undefined }
      })
    ).rejects.toThrow(/has not appeared on the registry/);
    expect(stuck.uploads).toHaveLength(2);
  });

  it('refuses to upload a file that changed after verification', async () => {
    const { directory } = await createArchiveSet();
    const verified = await verify(directory);
    await writeFile(verified.archives[0].path, 'tampered');
    const registryDouble = fakeRegistry();

    await expect(
      publishArchives(verified, {
        npm: registryDouble.npm,
        log: () => undefined
      })
    ).rejects.toThrow(/changed after verification/);
    expect(registryDouble.uploads).toEqual([]);
  });
});
