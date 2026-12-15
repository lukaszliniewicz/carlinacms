import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEditorId } from '@carlinacms/sveltekit/editor/id';

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('browser editor identity', () => {
  it('uses the native secure-context UUID implementation when available', () => {
    const randomUUID = vi.fn(() => '123e4567-e89b-42d3-a456-426614174000');
    vi.stubGlobal('crypto', { randomUUID });

    expect(createEditorId()).toBe('123e4567-e89b-42d3-a456-426614174000');
    expect(randomUUID).toHaveBeenCalledOnce();
  });

  it('creates a standards-shaped UUID on an insecure HTTP origin', () => {
    vi.stubGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array) => {
        bytes.set(Array.from({ length: bytes.length }, (_, index) => index));
        return bytes;
      }
    });

    const id = createEditorId();
    expect(id).toMatch(uuidPattern);
    expect(id).toBe('00010203-0405-4607-8809-0a0b0c0d0e0f');
  });

  it('keeps legacy editor environments operational without Web Crypto', () => {
    vi.stubGlobal('crypto', undefined);

    expect(createEditorId()).toMatch(uuidPattern);
  });
});
