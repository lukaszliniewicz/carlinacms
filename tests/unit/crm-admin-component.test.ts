// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { mount, tick, unmount } from 'svelte';
import { page } from '$app/state';
import CrmAdminScreen from '@carlinacms/module-crm/components/CrmAdminScreen.svelte';

let component: ReturnType<typeof mount> | undefined;

afterEach(async () => {
  if (component) await unmount(component);
  component = undefined;
  document.body.replaceChildren();
  delete page.data.interfaceLanguage;
});

describe('CRM administrator component', () => {
  it('hydrates a failed action draft once without a reactive update loop', async () => {
    const failedValues = {
      kind: 'person',
      names: [{ display: 'Submitted draft' }],
      contactPoints: [
        { kind: 'email', value: 'draft@example.test', verified: false }
      ],
      addresses: []
    };
    component = mount(CrmAdminScreen, {
      target: document.body,
      props: {
        data: {
          page: { items: [] },
          selected: {
            id: 'party-1',
            kind: 'person',
            state: 'active',
            displayName: 'Stored value',
            version: 3,
            names: [{ display: 'Stored value' }],
            contactPoints: [],
            addresses: [],
            editable: true
          },
          filters: {},
          createRequestId: 'fresh-request'
        },
        form: {
          success: false,
          message: 'Check the CRM fields and correct the invalid values.',
          values: failedValues
        }
      }
    });

    await tick();
    await tick();

    expect(
      document.querySelector<HTMLInputElement>('input[name="nameDisplay"]')
        ?.value
    ).toBe('Submitted draft');
    expect(
      document.querySelector<HTMLInputElement>('input[name="contactValue"]')
        ?.value
    ).toBe('draft@example.test');
    expect(document.body.textContent).toContain('Unsaved party changes');
  });

  it('hydrates failed note values independently without a reactive update loop', async () => {
    component = mount(CrmAdminScreen, {
      target: document.body,
      props: {
        data: {
          page: { items: [] },
          selected: {
            id: 'party-2',
            kind: 'person',
            state: 'active',
            displayName: 'Stored party',
            version: 1,
            names: [{ display: 'Stored party' }],
            contactPoints: [],
            addresses: [],
            editable: true
          },
          interactions: { items: [] },
          filters: {},
          createRequestId: 'fresh-create-request',
          interactionRequestId: 'fresh-note-request'
        },
        form: {
          success: false,
          message:
            'Check the note title and body and correct the invalid values.',
          noteValues: {
            partyId: 'party-2',
            title: 'Recovered title',
            body: 'Recovered body',
            interactionRequestId: 'submitted-note-request'
          }
        }
      }
    });

    await tick();
    await tick();

    expect(
      document.querySelector<HTMLInputElement>('input[name="interactionTitle"]')
        ?.value
    ).toBe('Recovered title');
    expect(
      document.querySelector<HTMLTextAreaElement>(
        'textarea[name="interactionBody"]'
      )?.value
    ).toBe('Recovered body');
    expect(document.body.textContent).toContain('Unsaved note');
  });

  it('renders native association controls and hydrates tag/relationship recovery independently', async () => {
    component = mount(CrmAdminScreen, {
      target: document.body,
      props: {
        data: {
          page: {
            items: [
              {
                id: 'party-3',
                kind: 'person',
                state: 'active',
                displayName: 'Other party'
              }
            ]
          },
          selected: {
            id: 'party-1',
            kind: 'person',
            state: 'active',
            displayName: 'Selected party',
            version: 4,
            names: [{ display: 'Selected party' }],
            contactPoints: [],
            addresses: [],
            editable: true
          },
          interactions: { items: [] },
          associations: {
            configured: true,
            version: 4,
            tags: [{ key: 'vip', label: 'VIP' }],
            outgoing: [],
            incoming: [],
            tagOptions: [
              { key: 'vip', label: 'VIP' },
              { key: 'newsletter', label: 'Newsletter' }
            ],
            relationshipTypeOptions: [
              {
                key: 'colleague',
                sourceLabel: 'Colleague',
                targetLabel: 'Colleague'
              }
            ]
          },
          filters: {}
        },
        form: {
          success: false,
          tagValues: {
            partyId: 'party-1',
            lockVersion: 4,
            tagKeys: ['newsletter'],
            requestId: 'retry-tags'
          },
          relationshipValues: {
            partyId: 'party-1',
            lockVersion: 4,
            relationships: [
              { targetPartyId: 'party-3', relationType: 'colleague' }
            ],
            requestId: 'retry-links'
          }
        }
      }
    });

    await tick();
    await tick();

    const tagCheckboxes = [
      ...document.querySelectorAll<HTMLInputElement>('input[name="tagKey"]')
    ];
    expect(
      tagCheckboxes.find((input) => input.value === 'newsletter')?.checked
    ).toBe(true);
    expect(
      document.querySelector<HTMLSelectElement>(
        'select[name="relationshipTargetPartyId"]'
      )?.value
    ).toBe('party-3');
    expect(
      document.querySelector<HTMLSelectElement>(
        'select[name="relationshipType"]'
      )?.value
    ).toBe('colleague');
    expect(document.body.textContent).toContain('Unsaved tag changes');
    expect(document.body.textContent).toContain('Unsaved relationship changes');
  });

  it('blocks a silently normalized association retry until the administrator edits it', async () => {
    component = mount(CrmAdminScreen, {
      target: document.body,
      props: {
        data: {
          page: {
            items: [
              {
                id: 'party-3',
                kind: 'person',
                state: 'active',
                displayName: 'Other party'
              }
            ]
          },
          selected: {
            id: 'party-1',
            kind: 'person',
            state: 'active',
            displayName: 'Selected party',
            version: 4,
            names: [{ display: 'Selected party' }],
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
          filters: {}
        },
        form: {
          success: false,
          tagValues: {
            partyId: 'party-1',
            lockVersion: 4,
            tagKeys: ['vip', 'vip'],
            recoveryRequiresReview: true
          },
          relationshipValues: {
            partyId: 'party-1',
            lockVersion: 4,
            relationships: [
              { targetPartyId: 'party-gone', relationType: 'unknown' }
            ],
            recoveryRequiresReview: true
          }
        }
      }
    });
    await tick();

    const saveTags = [
      ...document.querySelectorAll<HTMLButtonElement>('button[type="submit"]')
    ].find((button) => button.textContent === 'Save tags');
    const saveRelationships = [
      ...document.querySelectorAll<HTMLButtonElement>('button[type="submit"]')
    ].find((button) => button.textContent === 'Save relationships');
    expect(saveTags?.disabled).toBe(false);
    expect(saveRelationships?.disabled).toBe(false);
    const reviewChecks = [
      ...document.querySelectorAll<HTMLInputElement>(
        'input[name="associationRecoveryReviewed"]'
      )
    ];
    expect(reviewChecks).toHaveLength(2);
    expect(reviewChecks.every((input) => input.required)).toBe(true);
    expect(document.body.textContent).toContain('Submitted tag keys');
    expect(document.body.textContent).toContain('party-gone');

    const vip = document.querySelector<HTMLInputElement>(
      'input[name="tagKey"][value="vip"]'
    );
    vip?.click();
    const relationshipType = document.querySelector<HTMLSelectElement>(
      'select[name="relationshipType"]'
    );
    relationshipType?.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    expect(
      document.querySelectorAll('input[name="associationRecoveryReviewed"]')
    ).toHaveLength(0);
  });

  it('renders an active-only merge review with the secret confined to its apply form', async () => {
    component = mount(CrmAdminScreen, {
      target: document.body,
      props: {
        data: {
          page: { items: [] },
          selected: {
            id: 'party-1',
            kind: 'person',
            state: 'active',
            displayName: 'Selected party',
            version: 4,
            names: [{ display: 'Selected party' }],
            contactPoints: [],
            addresses: [],
            editable: true
          },
          mergeCandidates: [
            {
              id: 'party-2',
              kind: 'person',
              state: 'active',
              displayName: 'Candidate party',
              version: 3
            }
          ],
          interactions: { items: [] },
          filters: {}
        },
        form: {
          mergeReview: {
            survivorPartyId: 'party-1',
            loserPartyId: 'party-2',
            survivorExpectedVersion: 4,
            loserExpectedVersion: 3,
            planHash: 'a'.repeat(64),
            reviewToken: 'raw-review-secret',
            requestId: 'merge-request-1',
            expiresAt: '2026-08-22T12:10:00.000Z',
            counts: {
              names: 2,
              contacts: 1,
              addresses: 0,
              sources: 1,
              tags: 0,
              interactions: 1
            }
          }
        }
      }
    });
    await tick();
    expect(document.body.textContent).toContain('Irreversible action.');
    expect(document.body.textContent).toContain('Selected party');
    expect(
      document.querySelector(
        'form[action="?/applyMerge"] input[name="reviewToken"]'
      )
    ).toHaveProperty('value', 'raw-review-secret');
    expect(
      document.querySelector('input[name="mergeAcknowledged"]')
    ).toHaveProperty('required', true);
    expect(document.body.textContent).not.toContain('raw-review-secret');
  });

  it('renders a merged party without PII and only links to its canonical survivor', async () => {
    component = mount(CrmAdminScreen, {
      target: document.body,
      props: {
        data: {
          page: {
            items: [
              {
                id: 'loser-1',
                kind: 'person',
                state: 'merged',
                displayName: 'Merged party'
              }
            ]
          },
          selected: {
            id: 'loser-1',
            kind: 'person',
            state: 'merged',
            displayName: 'Merged party',
            version: 6,
            names: [],
            contactPoints: [],
            addresses: [],
            editable: false,
            canonicalPartyId: 'survivor-1'
          },
          filters: {}
        }
      }
    });
    await tick();
    expect(document.body.textContent).toContain(
      'This metadata-only record has been merged'
    );
    expect(document.body.textContent).not.toContain('Ada Lovelace');
    expect(
      document.querySelector<HTMLAnchorElement>(
        'a[href="/admin/crm?partyId=survivor-1"]'
      )?.textContent
    ).toContain('Open surviving party');
    expect(document.querySelector('.crm-merge')).toBeNull();
  });

  it('renders the CRM screen in Polish with catalogue words for codes', async () => {
    page.data.interfaceLanguage = 'pl';
    const occurredAt = '2026-08-22T12:10:00.000Z';
    component = mount(CrmAdminScreen, {
      target: document.body,
      props: {
        data: {
          page: {
            items: [
              {
                id: 'party-1',
                kind: 'person',
                state: 'active',
                displayName: 'Stored party'
              }
            ]
          },
          selected: {
            id: 'party-1',
            kind: 'person',
            state: 'active',
            displayName: 'Stored party',
            version: 4,
            names: [{ display: 'Stored party' }],
            contactPoints: [],
            addresses: [],
            editable: true
          },
          interactions: {
            items: [
              {
                id: 'interaction-1',
                kind: 'note',
                occurredAt,
                title: 'Stored note title',
                body: 'Stored note body',
                actorId: null
              }
            ]
          },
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
          mergeCandidates: [
            {
              id: 'party-2',
              kind: 'person',
              state: 'active',
              displayName: 'Candidate party',
              version: 3
            }
          ],
          filters: {}
        }
      }
    });
    await tick();

    expect(document.body.textContent).toContain('Nowy podmiot');
    expect(document.body.textContent).toContain('Podmioty');
    expect(document.body.textContent).toContain('Wybrany podmiot');
    expect(document.body.textContent).toContain(
      'Rodzaj: Osoba · Stan: Aktywny'
    );
    expect(document.body.textContent).toContain('Zapisz zmiany');
    expect(document.body.textContent).toContain('Zapisana wersja');
    expect(document.body.textContent).toContain('Notatki i interakcje');
    expect(document.body.textContent).toContain('Notatka');
    // Times are shown in UTC, named, so server and browser agree.
    expect(document.body.textContent).toContain('22 sie 2026, 12:10 UTC');
    expect(document.body.textContent).toContain('Dodaj notatkę');
    expect(document.body.textContent).toContain('Tagi (wybrano 0)');
    expect(document.body.textContent).toContain('Zapisz tagi');
    expect(document.body.textContent).toContain('Relacji wychodzących (0)');
    expect(document.body.textContent).toContain('Zapisz relacje');
    expect(document.body.textContent).toContain('Brak relacji przychodzących.');
    expect(document.body.textContent).toContain(
      'Łączenie zduplikowanych podmiotów'
    );
    expect(document.body.textContent).toContain(
      'Łącz tylko dwa aktywne rekordy osoby'
    );
    expect(document.body.textContent).toContain(
      'Przygotuj sprawdzenie połączenia'
    );
    // Stored data is never translated.
    expect(document.body.textContent).toContain('Stored party');
    expect(document.body.textContent).toContain('Stored note title');
    expect(document.body.textContent).toContain('VIP');
    expect(document.body.textContent).not.toContain('Save changes');
    expect(document.body.textContent).not.toContain('Notes and interactions');
    expect(document.body.textContent).not.toContain(occurredAt);
  });
});
