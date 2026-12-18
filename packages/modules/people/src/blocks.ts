import type { BlockDefinition } from '@carlinacms/core/cms-registry';
import type { LocaleCode } from '@carlinacms/core/content-types';
import { managedBlock } from '@carlinacms/sveltekit/content/dynamic-blocks';

export const peopleDirectoryBlock = {
  id: 'people.directory',
  moduleId: 'people',
  kind: 'team',
  schemaVersion: 1,
  label: 'Team directory',
  labels: {
    en: 'Team directory',
    de: 'Teamverzeichnis'
  },
  description:
    'Localized managed people records placed in the page content flow.',
  managed: true,
  palette: {
    kind: 'team',
    category: 'Managed'
  },
  localizedFields: [],
  mediaRoles: [
    {
      path: 'members.*.portraitMediaId',
      role: 'content',
      acceptedKinds: ['image'],
      altPath: 'members.*.portraitAlt',
      focalPoint: true
    }
  ],
  structuralCapabilities: {
    insert: true,
    remove: true,
    reorder: true,
    duplicate: false,
    children: 'fixed'
  },
  adapters: {
    renderer: 'people.directory',
    editor: 'people.directory'
  },
  authoring: {
    configurable: false,
    fields: {
      placement:
        'The block places the managed People directory; its records use the dedicated People editor.'
    },
    constraints: [
      'Keep data-content-block="team", data-locale, and data-block-id unchanged.'
    ],
    workflow: [
      'Place the block once on its matching page.',
      'Use People operations to edit, translate, publish, and reorder records.'
    ]
  },
  adminPath: '/admin/team',
  translationGuidance:
    'Translate names, summaries, biographies, and portrait text in the bilingual Team editor.',
  agentGuidance:
    'Manage directory records with People operations; do not rewrite the placement marker.'
} as const satisfies BlockDefinition;

export type PeopleDirectoryBlock = typeof peopleDirectoryBlock;

export function peopleDirectoryBlockLabel(locale: LocaleCode) {
  return (
    peopleDirectoryBlock.labels[
      locale as keyof typeof peopleDirectoryBlock.labels
    ] ?? peopleDirectoryBlock.label
  );
}

export function peopleDirectoryBlockDescriptor(
  label: string = peopleDirectoryBlock.label
) {
  return {
    kind: peopleDirectoryBlock.kind,
    label,
    description: peopleDirectoryBlock.description,
    adminPath: peopleDirectoryBlock.adminPath,
    translationGuidance: peopleDirectoryBlock.translationGuidance,
    managed: peopleDirectoryBlock.managed,
    palette: peopleDirectoryBlock.palette,
    localizedFields: peopleDirectoryBlock.localizedFields,
    mediaRoles: peopleDirectoryBlock.mediaRoles,
    structuralCapabilities: peopleDirectoryBlock.structuralCapabilities,
    adapters: peopleDirectoryBlock.adapters,
    authoring: peopleDirectoryBlock.authoring,
    agentGuidance: peopleDirectoryBlock.agentGuidance
  };
}

export function peopleDirectoryBlockMarkup(locale: LocaleCode) {
  return managedBlock(
    peopleDirectoryBlock.kind,
    locale,
    peopleDirectoryBlockLabel(locale)
  );
}
