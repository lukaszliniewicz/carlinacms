import { describe, expect, it } from 'vitest';
import {
  configuredUserProvisioningMethod,
  isUserProvisioningMethod,
  passwordChangeRestrictedRequest
} from '@carlinacms/sveltekit/auth/user-provisioning';

describe('user provisioning methods', () => {
  it('accepts both supported account setup paths', () => {
    expect(isUserProvisioningMethod('email_link')).toBe(true);
    expect(isUserProvisioningMethod('temporary_password')).toBe(true);
    expect(isUserProvisioningMethod('plaintext_email')).toBe(false);
  });

  it('keeps email setup as the safe default for missing or invalid configuration', () => {
    expect(configuredUserProvisioningMethod(undefined)).toBe('email_link');
    expect(configuredUserProvisioningMethod('invalid')).toBe('email_link');
    expect(configuredUserProvisioningMethod('temporary_password')).toBe(
      'temporary_password'
    );
  });
});

describe('temporary-password access gate', () => {
  it('allows only the password-change page inside the editor until completion', () => {
    expect(passwordChangeRestrictedRequest('/admin/change-password')).toBe(
      false
    );
    expect(passwordChangeRestrictedRequest('/api/auth/change-password')).toBe(
      false
    );
    expect(passwordChangeRestrictedRequest('/admin')).toBe(true);
    expect(passwordChangeRestrictedRequest('/admin/users')).toBe(true);
    expect(passwordChangeRestrictedRequest('/api/admin/pages')).toBe(true);
    expect(passwordChangeRestrictedRequest('/api/v1/pages')).toBe(true);
    expect(passwordChangeRestrictedRequest('/api/mcp')).toBe(true);
  });

  it('blocks frontend edit-mode entry but permits ordinary public pages', () => {
    expect(passwordChangeRestrictedRequest('/en/vision')).toBe(false);
    expect(passwordChangeRestrictedRequest('/en/vision', '', '1')).toBe(true);
    expect(
      passwordChangeRestrictedRequest(
        '/en/vision',
        'northstar_edit_mode=1',
        null
      )
    ).toBe(true);
  });

  it('lets sign-in and the session through while edit mode is remembered', () => {
    for (const path of ['/api/auth/get-session', '/api/auth/sign-in/email']) {
      expect(
        passwordChangeRestrictedRequest(path, 'northstar_edit_mode=1', null)
      ).toBe(false);
    }
    expect(
      passwordChangeRestrictedRequest(
        '/api/admin/pages',
        'northstar_edit_mode=1',
        null
      )
    ).toBe(true);
  });
});
