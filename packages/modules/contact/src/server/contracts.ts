import { z } from 'zod';

export const contactSettingsPatchShape = {
  contactName: z
    .string()
    .max(255)
    .optional()
    .describe(
      'Public contact person or organization shown on the contact page and in the footer.'
    ),
  contactStreet: z
    .string()
    .max(255)
    .optional()
    .describe(
      'Public street address shown on the contact page and in structured organization data.'
    ),
  contactPostalCode: z
    .string()
    .max(60)
    .optional()
    .describe('Public postal code shown with the contact address.'),
  contactCity: z
    .string()
    .max(180)
    .optional()
    .describe(
      'Public city shown with the contact address and in structured organization data.'
    ),
  contactPhoneDisplay: z
    .string()
    .max(120)
    .optional()
    .describe(
      'Human-readable public telephone number, including desired spacing and punctuation.'
    ),
  contactPhone: z
    .string()
    .max(120)
    .optional()
    .describe(
      'Machine-readable telephone value used by the tel link and structured organization data, for example +49123456789.'
    ),
  contactEmail: z
    .string()
    .max(320)
    .optional()
    .describe(
      'Public contact email shown on the contact page and in the footer. Form delivery may instead use the deployment-level CONTACT_TO override.'
    ),
  contactFormHeading: z
    .string()
    .max(255)
    .optional()
    .describe('Localized heading displayed above the contact form.'),
  contactFormIntro: z
    .string()
    .max(1000)
    .optional()
    .describe('Localized instructions displayed above the contact form.'),
  contactNameLabel: z
    .string()
    .max(180)
    .optional()
    .describe('Localized label for the contact form name field.'),
  contactEmailLabel: z
    .string()
    .max(180)
    .optional()
    .describe('Localized label for the contact form email field.'),
  contactMessageLabel: z
    .string()
    .max(180)
    .optional()
    .describe('Localized label for the contact form message field.'),
  contactSubmitLabel: z
    .string()
    .max(180)
    .optional()
    .describe('Localized text on the contact form submit button.'),
  contactRequiredLabel: z
    .string()
    .max(180)
    .optional()
    .describe(
      'Localized word or phrase used to mark required contact form fields.'
    )
} as const;

export const contactSettingsPatchSchema = z
  .object(contactSettingsPatchShape)
  .strict();
