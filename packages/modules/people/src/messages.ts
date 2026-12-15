export const peopleLocaleMessageKeys = [
  'teamMembers',
  'editTeam',
  'editTeamHelp',
  'addPerson',
  'photo',
  'readBiography',
  'learnMoreAbout',
  'meetTeam',
  'addMember'
] as const;

export type PeopleLocaleMessageKey = (typeof peopleLocaleMessageKeys)[number];

export type PeopleLocaleMessages = Record<PeopleLocaleMessageKey, string>;

export const defaultPeopleLocaleMessages: Record<string, PeopleLocaleMessages> =
  {
    en: {
      teamMembers: 'Team members',
      editTeam: 'Edit Team',
      editTeamHelp: 'Add, edit, remove or reorder members on the page.',
      addPerson: 'Add person',
      photo: 'Photo',
      readBiography: 'Read full biography',
      learnMoreAbout: 'Learn more about {name}',
      meetTeam: 'Meet the team',
      addMember: 'Add member'
    },
    de: {
      teamMembers: 'Teammitglieder',
      editTeam: 'Team bearbeiten',
      editTeamHelp:
        'Mitglieder hinzufügen, bearbeiten, entfernen oder neu anordnen.',
      addPerson: 'Person hinzufügen',
      photo: 'Foto',
      readBiography: 'Vollständige Biografie lesen',
      learnMoreAbout: 'Mehr über {name}',
      meetTeam: 'Team kennenlernen',
      addMember: 'Mitglied hinzufügen'
    }
  };

export function fallbackPeopleLocaleMessages(
  locale: string,
  fallbackLocale = 'en'
): PeopleLocaleMessages {
  const messages =
    defaultPeopleLocaleMessages[locale] ??
    defaultPeopleLocaleMessages[fallbackLocale];
  if (!messages) {
    throw new Error(
      `No People interface-message catalog exists for fallback locale "${fallbackLocale}".`
    );
  }
  return messages;
}

export function withPeopleLocaleMessages<
  T extends Record<string, string | undefined>
>(
  messages: T,
  locale: string,
  fallbackLocale = 'en'
): T & PeopleLocaleMessages {
  return {
    ...fallbackPeopleLocaleMessages(locale, fallbackLocale),
    ...messages
  };
}
