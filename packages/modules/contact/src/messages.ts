export const contactLocaleMessageKeys = [
  'contact',
  'directContact',
  'getInTouch',
  'privacyAcknowledgement',
  'privacyNotice',
  'contactInvalid',
  'contactSuccess',
  'contactRateLimited',
  'contactDeliveryFailed',
  'contactCorrection',
  'privacyExplanation'
] as const;

export type ContactLocaleMessageKey = (typeof contactLocaleMessageKeys)[number];

export type ContactLocaleMessages = Record<ContactLocaleMessageKey, string>;

export const defaultContactLocaleMessages: Record<
  string,
  ContactLocaleMessages
> = {
  en: {
    contact: 'Contact',
    directContact: 'Direct contact',
    getInTouch: 'Get in touch',
    privacyAcknowledgement: 'By sending this form you acknowledge the',
    privacyNotice: 'Privacy Notice',
    contactInvalid: 'Please review the highlighted fields.',
    contactSuccess: 'Thank you. Your message has been sent.',
    contactRateLimited: 'Too many requests. Please try again later.',
    contactDeliveryFailed:
      'The message could not be sent just now. Please contact us directly.',
    contactCorrection: 'Please correct the following:',
    privacyExplanation:
      'When you send this form, your details are used to answer your enquiry. Read the Privacy Notice for details.'
  },
  de: {
    contact: 'Kontakt',
    directContact: 'Direkter Kontakt',
    getInTouch: 'Kontakt aufnehmen',
    privacyAcknowledgement: 'Mit dem Absenden bestätigen Sie die',
    privacyNotice: 'Datenschutzhinweise',
    contactInvalid: 'Bitte prüfen Sie die markierten Felder.',
    contactSuccess: 'Vielen Dank. Ihre Nachricht wurde gesendet.',
    contactRateLimited:
      'Zu viele Anfragen. Bitte versuchen Sie es später erneut.',
    contactDeliveryFailed:
      'Die Nachricht konnte gerade nicht gesendet werden. Bitte kontaktieren Sie uns direkt.',
    contactCorrection: 'Bitte korrigieren Sie folgende Angaben:',
    privacyExplanation:
      'Mit dem Absenden werden Ihre Angaben zur Bearbeitung Ihrer Anfrage verwendet. Einzelheiten finden Sie in den Datenschutzhinweisen.'
  }
};

export function fallbackContactLocaleMessages(
  locale: string,
  fallbackLocale = 'en'
): ContactLocaleMessages {
  const messages =
    defaultContactLocaleMessages[locale] ??
    defaultContactLocaleMessages[fallbackLocale];
  if (!messages) {
    throw new Error(
      `No Contact interface-message catalog exists for fallback locale "${fallbackLocale}".`
    );
  }
  return messages;
}

export function withContactLocaleMessages<
  T extends Record<string, string | undefined>
>(
  messages: T,
  locale: string,
  fallbackLocale = 'en',
  fallbackOverrides: Partial<ContactLocaleMessages> = {}
): T & ContactLocaleMessages {
  return {
    ...fallbackContactLocaleMessages(locale, fallbackLocale),
    ...fallbackOverrides,
    ...messages
  };
}
