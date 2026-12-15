import { describe, expect, it } from 'vitest';
import {
  inspectSiteModuleEngineSource,
  planSiteModuleEngineUpdate,
  satisfiesSiteModuleEngineVersion
} from '../../packages/cms-cli/src/site-module-engine.mjs';

describe('site-module engine compatibility', () => {
  it('uses the same zero-major caret semantics as the CMS registry', () => {
    expect(satisfiesSiteModuleEngineVersion('0.5.1', '^0.5.0')).toBe(true);
    expect(satisfiesSiteModuleEngineVersion('0.6.0', '^0.5.0')).toBe(false);
    expect(satisfiesSiteModuleEngineVersion('1.4.0', '^1.2.3')).toBe(true);
    expect(satisfiesSiteModuleEngineVersion('2.0.0', '^1.2.3')).toBe(false);
  });

  it('rewrites one static incompatible declaration without disturbing site code', () => {
    const source = `export const siteModule = {\n  id: 'site',\n  engineVersion: '^0.4.0',\n  version: '1.0.0'\n};\n`;
    const planned = planSiteModuleEngineUpdate(source, '0.5.1');
    expect(planned).toMatchObject({
      from: '^0.4.0',
      to: '^0.5.1',
      changed: true
    });
    expect(planned.payload).toContain("engineVersion: '^0.5.1'");
    expect(planned.payload).toContain("version: '1.0.0'");
  });

  it('keeps compatible ranges and rejects ambiguous declarations', () => {
    const source = "export const siteModule = { engineVersion: '^0.5.0' };\n";
    expect(planSiteModuleEngineUpdate(source, '0.5.1')).toMatchObject({
      changed: false,
      from: '^0.5.0',
      to: '^0.5.0',
      payload: source
    });
    expect(() =>
      inspectSiteModuleEngineSource(
        "const first = { engineVersion: '^0.4.0' }; const second = { engineVersion: '^0.5.0' };"
      )
    ).toThrow('More than one engineVersion');
  });
});
