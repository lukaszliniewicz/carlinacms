import { describe, expect, it } from 'vitest';
import { compactCode } from '../helpers/source-contracts';

describe('generated source contract assertions', () => {
  it('ignores line wrapping after template expressions', () => {
    expect(compactCode('const x = `hello ${name}`; f(\n value\n);')).toBe(
      compactCode('const x=`hello ${name}`;f(value);')
    );
  });
  it('preserves whitespace inside literal content', () => {
    expect(compactCode("f('hello world')")).not.toBe(
      compactCode("f('helloworld')")
    );
    expect(compactCode('f(`hello world`)')).not.toBe(
      compactCode('f(`helloworld`)')
    );
  });
});
