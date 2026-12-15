import { describe, expect, it } from 'vitest';
import { affectedRowCount } from '@carlinacms/sveltekit/server/db/results';

describe('page-pair compare-and-swap writes', () => {
  it('accepts exactly one affected row and treats missing headers as a conflict', () => {
    expect(affectedRowCount([{ affectedRows: 1 }, []])).toBe(1);
    expect(affectedRowCount([{ affectedRows: 0 }, []])).toBe(0);
    expect(affectedRowCount(undefined)).toBe(0);
  });
});
