import { randomUUID } from 'node:crypto';
import {
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  statfs,
  writeFile
} from 'node:fs/promises';
import { dirname, relative, resolve, sep } from 'node:path';
import type {
  MediaStorage,
  MediaStorageEntry,
  MediaStorageWriteOptions
} from '@carlinacms/core/media-storage';

export class FileSystemMediaStorage implements MediaStorage {
  readonly implementation = 'filesystem';
  readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  private pathFor(key: string) {
    const normalized = key.replaceAll('\\', '/');
    if (!normalized || normalized.startsWith('/'))
      throw new Error(`Invalid media storage key: ${key}`);
    const target = resolve(this.root, normalized);
    if (
      !normalized ||
      target === this.root ||
      !target.startsWith(`${this.root}${sep}`)
    ) {
      throw new Error(`Invalid media storage key: ${key}`);
    }
    return target;
  }

  private keyFor(path: string) {
    return relative(this.root, path).replaceAll('\\', '/');
  }

  async ensureReady() {
    await Promise.all([
      mkdir(this.root, { recursive: true }),
      mkdir(this.pathFor('originals'), { recursive: true }),
      mkdir(this.pathFor('variants'), { recursive: true })
    ]);
  }

  async availableBytes() {
    await mkdir(this.root, { recursive: true });
    const disk = await statfs(this.root);
    return disk.bavail * disk.bsize;
  }

  async read(key: string) {
    return readFile(this.pathFor(key));
  }

  async readRange(key: string, start: number, endExclusive: number) {
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(endExclusive) ||
      start < 0 ||
      endExclusive <= start
    ) {
      throw new Error('Invalid media byte range.');
    }
    const length = endExclusive - start;
    const handle = await open(this.pathFor(key), 'r');
    try {
      const buffer = Buffer.allocUnsafe(length);
      const { bytesRead } = await handle.read(buffer, 0, length, start);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }

  async write(
    key: string,
    data: Uint8Array,
    options: MediaStorageWriteOptions = {}
  ) {
    const target = this.pathFor(key);
    await mkdir(dirname(target), { recursive: true });
    if (!options.overwrite) {
      await writeFile(target, data, { flag: 'wx' });
      return;
    }

    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, data, { flag: 'wx' });
      try {
        await rename(temporary, target);
      } catch (cause) {
        const code = (cause as NodeJS.ErrnoException).code;
        if (code !== 'EEXIST' && code !== 'EPERM') throw cause;
        await rm(target, { force: true });
        await rename(temporary, target);
      }
    } finally {
      await rm(temporary, { force: true }).catch(() => undefined);
    }
  }

  async delete(key: string) {
    await rm(this.pathFor(key), { force: true });
  }

  async stat(key: string): Promise<MediaStorageEntry | null> {
    const details = await stat(this.pathFor(key)).catch(() => null);
    return details?.isFile() ? { key, byteSize: details.size } : null;
  }

  async list(prefix: string) {
    const root = this.pathFor(prefix);
    const entries: MediaStorageEntry[] = [];
    const visit = async (directory: string) => {
      for (const entry of await readdir(directory, {
        withFileTypes: true
      }).catch(() => [])) {
        const path = resolve(directory, entry.name);
        if (!path.startsWith(`${this.root}${sep}`)) continue;
        if (entry.isDirectory()) await visit(path);
        else if (entry.isFile()) {
          const details = await stat(path);
          entries.push({ key: this.keyFor(path), byteSize: details.size });
        }
      }
    };
    await visit(root);
    return entries;
  }
}

const defaultMediaStorage = new FileSystemMediaStorage(
  process.env.MEDIA_ROOT ?? './var/media'
);

export function getMediaStorage(): MediaStorage {
  return defaultMediaStorage;
}
