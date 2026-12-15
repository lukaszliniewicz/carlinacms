// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import CrmAdminScreen from '@carlinacms/module-crm/components/CrmAdminScreen.svelte';

describe('CRM administrator SSR recovery', () => {
  it('renders failed party, note, and association drafts before browser effects run', () => {
    const { body } = render(CrmAdminScreen, {
      props: {
        data: {
          page: {
            items: [
              {
                id: 'party-2',
                kind: 'person',
                state: 'active',
                displayName: 'Related party'
              }
            ]
          },
          selected: {
            id: 'party-1',
            kind: 'person',
            state: 'active',
            displayName: 'Stored value',
            version: 4,
            names: [{ display: 'Stored value' }],
            contactPoints: [],
            addresses: [],
            editable: true
          },
          interactions: { items: [] },
          associations: {
            configured: true,
            version: 4,
            tags: [],
            outgoing: [],
            incoming: [],
            tagOptions: [{ key: 'vip', label: 'VIP' }],
            relationshipTypeOptions: [
              {
                key: 'colleague',
                sourceLabel: 'Colleague',
                targetLabel: 'Colleague'
              }
            ]
          },
          filters: {},
          interactionRequestId: 'fresh-note-request'
        },
        form: {
          values: {
            kind: 'person',
            names: [{ display: 'Submitted SSR' }],
            contactPoints: [],
            addresses: []
          },
          noteValues: {
            partyId: 'party-1',
            title: 'SSR note',
            body: 'SSR note body',
            interactionRequestId: 'submitted-note-request'
          },
          tagValues: {
            partyId: 'party-1',
            lockVersion: 4,
            tagKeys: ['vip'],
            recoveryRequiresReview: true
          },
          relationshipValues: {
            partyId: 'party-1',
            lockVersion: 4,
            relationships: [
              { targetPartyId: 'party-2', relationType: 'colleague' }
            ]
          }
        }
      }
    });

    expect(body).toContain('value="Submitted SSR"');
    expect(body).toContain('value="SSR note"');
    expect(body).toContain('SSR note body');
    expect(body).toMatch(/name="tagKey"[^>]*checked/u);
    expect(body).toMatch(/name="associationRecoveryReviewed"[^>]*required/u);
    expect(body).not.toMatch(/>Save tags<\/button>[^<]*disabled/u);
    expect(body).toMatch(
      /name="relationshipTargetPartyId"[\s\S]*value="party-2"[^>]*selected/u
    );
  });
});
