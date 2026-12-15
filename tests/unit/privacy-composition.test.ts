import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  dataSubjectIdentityCapability,
  dataSubjectRetentionCapability,
  dataSubjectRetentionParticipantCollection
} from '@carlinacms/core/private-domain-capabilities';
import type { SiteDefinition } from '@carlinacms/core/site-definition';
import {
  composeSite,
  type SiteComposition
} from '@carlinacms/sveltekit/server/composition';
import { dataSubjectRetentionContribution } from '@carlinacms/sveltekit/server/data-subject-retention-contribution';
import { crmContribution } from '@carlinacms/module-crm/server/contribution';
import { consentContribution } from '@carlinacms/module-consent/server/contribution';
import type { ConsentPreferencePolicy } from '@carlinacms/module-consent/server/contracts';

// The engine reads none of the site fields beyond localization and ids.
const site = {
  id: 'test-site',
  name: 'Test site',
  localization: {
    primaryLocale: 'en',
    fallbackLocale: 'en',
    locales: [
      {
        code: 'en',
        englishName: 'English',
        nativeName: 'English',
        direction: 'ltr',
        ogLocale: 'en_GB',
        status: 'active',
        sortOrder: 1
      }
    ]
  }
} as unknown as SiteDefinition;

const preferencePolicy: ConsentPreferencePolicy = Object.freeze({
  policyVersion: 'necessary-only-v1',
  publicProtocolId: 'consent.preference.replace',
  optionalPurposes: Object.freeze([])
});

const presentation = {
  globalPolicyPath: null,
  noticePathTemplates: Object.freeze({})
} as {
  readonly globalPolicyPath: string | null;
  readonly noticePathTemplates: Readonly<Record<string, string>>;
};

/** Distinct fresh key material; no test value ever resembles a real secret. */
const freshKey = () => randomBytes(32).toString('base64url');

function validEnvironment(
  sharedKey?: string
): Record<string, string | undefined> {
  const subjectCurrent = freshKey();
  const subjectRetiring = freshKey();
  return {
    CRM_DEFAULT_PHONE_COUNTRY: 'PL',
    CRM_LOOKUP_ACTIVE_KEY_ID: 'crm-current',
    CRM_LOOKUP_KEYS_JSON: JSON.stringify([
      { id: 'crm-current', key: sharedKey ?? freshKey() },
      { id: 'crm-retiring', key: freshKey() }
    ]),
    CRM_RECTIFICATION_HMAC_KEY: freshKey(),
    CONSENT_LEGAL_HOLD_REASON_CODE: 'controller-legal-dispute',
    CONSENT_CSRF_ACTIVE_KEY_ID: 'consent-csrf-current',
    CONSENT_CSRF_KEYS_JSON: JSON.stringify([
      { id: 'consent-csrf-current', key: sharedKey ?? freshKey() },
      { id: 'consent-csrf-retiring', key: freshKey() }
    ]),
    CONSENT_PUBLIC_PROTOCOL_HMAC_KEY: freshKey(),
    CONSENT_SUBJECT_TOKEN_ACTIVE_KEY_ID: 'consent-current',
    CONSENT_SUBJECT_TOKEN_KEYS_JSON: JSON.stringify([
      { id: 'consent-retiring', key: subjectRetiring },
      { id: 'consent-current', key: subjectCurrent }
    ]),
    ORIGIN: 'https://example.test'
  };
}

function composePrivacy(
  environment: Record<string, string | undefined>,
  includeCrm = true
): SiteComposition {
  const modules = ['crm', 'consent'];
  return composeSite({
    site,
    registry: { hasModule: (id: string) => modules.includes(id) },
    database: () => ({}),
    contributions: [
      ...(includeCrm ? [crmContribution()] : []),
      consentContribution({ preferencePolicy, presentation }),
      dataSubjectRetentionContribution()
    ],
    environment: () => environment
  });
}

async function settled(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
    return undefined;
  } catch (error) {
    return error;
  }
}

describe('privacy composition', () => {
  it('binds the retention coordinator with two participants and CRM as the identity finalizer', async () => {
    const composition = composePrivacy(validEnvironment());
    const coordinator = composition.container.resolve(
      dataSubjectRetentionCapability
    );

    // An invalid reference is rejected by the constructed coordinator before
    // any identity or database call, so the error proves the bind completed.
    const error = await settled(() =>
      coordinator.inspect(
        { subjectId: '', correlationId: 'correlation' },
        'export'
      )
    );
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(
      'Data-subject retention subject is invalid.'
    );

    const participants = composition.collect(
      dataSubjectRetentionParticipantCollection
    );
    expect(participants).toHaveLength(2);
    expect(
      participants
        .map(
          (registration) => registration.participant.descriptor.participantId
        )
        .sort()
    ).toEqual(['consent', 'crm']);
    const finalizers = participants.filter(
      (registration) => registration.anonymizationRole === 'identity-finalizer'
    );
    expect(finalizers).toHaveLength(1);
    expect(finalizers[0].participant.descriptor.participantId).toBe('crm');
    expect(
      participants.find(
        (registration) =>
          registration.participant.descriptor.participantId === 'consent'
      )?.anonymizationRole
    ).toBe('dependent');
  });

  it('fails at import when the identity provider is absent', () => {
    expect(() => composePrivacy(validEnvironment(), false)).toThrow(
      /Contribution "@carlinacms\/sveltekit\/data-subject-retention" requires capability "privacy\.data-subject-identity"/u
    );
  });

  it('reports reused key material across the CRM and Consent domains', () => {
    const shared = freshKey();
    const composition = composePrivacy(validEnvironment(shared));
    const readiness = composition.readiness();

    expect(readiness.ready).toBe(false);
    expect(readiness.configuration).toHaveLength(1);
    const issue = readiness.configuration[0];
    expect(issue.contribution).toBe('@carlinacms/module-consent');
    expect(issue.message).toContain('"crm.lookup"');
    expect(issue.message).toContain('"consent.csrf"');
    expect(issue.message).not.toContain(shared);
  });

  it('provides every privacy capability the private composition needs', () => {
    const composition = composePrivacy(validEnvironment());
    expect(composition.requirements.map((item) => item.capability.id)).toEqual([
      dataSubjectIdentityCapability.id
    ]);
    expect(
      composition.container.resolve(dataSubjectRetentionCapability)
    ).toBeDefined();
    expect(composition.readiness()).toMatchObject({
      ready: true,
      configuration: []
    });
  });
});
