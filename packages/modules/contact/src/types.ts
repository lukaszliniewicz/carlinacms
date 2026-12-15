export interface ContactSettings {
  contactName: string;
  contactStreet: string;
  contactPostalCode: string;
  contactCity: string;
  contactPhoneDisplay: string;
  contactPhone: string;
  contactEmail: string;
  contactFormHeading: string;
  contactFormIntro: string;
  contactNameLabel: string;
  contactEmailLabel: string;
  contactMessageLabel: string;
  contactSubmitLabel: string;
  contactRequiredLabel: string;
}

/**
 * Stable code for the contact settings notice. The server sends this code
 * (see `resolvePageData` in the contact runtime) and the editor chrome
 * turns it into a catalogue message; older callers that pass the English
 * eyebrow, heading, description and label fields directly still work.
 */
export const contactEditorNoticeCode = 'contact.settingsNotice' as const;

export interface ContactEditorNotice {
  readonly code?: string;
  readonly href: string;
  readonly eyebrow?: string;
  readonly heading?: string;
  readonly description?: string;
  readonly label?: string;
}

export interface ContactOrganizationProfile {
  name: string;
  siteName?: string;
  street: string;
  postalCode: string;
  city: string;
  phone: string;
  email: string;
}
