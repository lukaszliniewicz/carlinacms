export interface MediaStorageEntry {
  readonly key: string;
  readonly byteSize: number;
}

export interface MediaStorageWriteOptions {
  readonly overwrite?: boolean;
}

/**
 * Storage is addressed by stable, root-relative keys such as
 * `originals/<id>.jpg`. Implementations must reject keys that escape their
 * configured root or namespace.
 */
export interface MediaStorage {
  readonly implementation: string;
  ensureReady(): Promise<void>;
  availableBytes(): Promise<number | null>;
  read(key: string): Promise<Uint8Array>;
  /**
   * Optional efficient byte-range read. HTTP media delivery falls back to a
   * slice of read() for storage adapters that have not implemented this
   * capability yet.
   */
  readRange?(
    key: string,
    start: number,
    endExclusive: number
  ): Promise<Uint8Array>;
  write(
    key: string,
    data: Uint8Array,
    options?: MediaStorageWriteOptions
  ): Promise<void>;
  delete(key: string): Promise<void>;
  stat(key: string): Promise<MediaStorageEntry | null>;
  list(prefix: string): Promise<MediaStorageEntry[]>;
}
