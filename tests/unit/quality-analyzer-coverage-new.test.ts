import { describe, expect, it } from 'vitest';
import { assertAnalyzerCoverage } from '../../quality/analyzer-coverage.mjs';

describe('required analyzer source coverage', () => {
  it.each(['ESLint', 'dependency-cruiser'])(
    '%s rejects empty output',
    (tool) => {
      expect(() => assertAnalyzerCoverage(tool, [], 'quality/run.mjs')).toThrow(
        /did not report required source quality\/run\.mjs/u
      );
    }
  );

  it('recognizes the required source in relative and absolute analyzer paths', () => {
    expect(() =>
      assertAnalyzerCoverage(
        'ESLint',
        [{ filePath: 'quality/run.mjs' }],
        'quality/run.mjs'
      )
    ).not.toThrow();
    expect(() =>
      assertAnalyzerCoverage(
        'dependency-cruiser',
        [{ source: '/workspace/quality/run.mjs' }],
        'quality/run.mjs'
      )
    ).not.toThrow();
  });
});
