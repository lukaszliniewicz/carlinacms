import type { BookingPublicCommercialTerms } from '../public/commercial-terms';
import {
  assertBookingCommunicationTemplate,
  type BookingCommunicationLocale,
  type BookingCommunicationRecipientKind,
  type BookingCommunicationTemplate,
  type BookingCommunicationTopic,
  type BookingCommunicationVariableValues
} from './communication-contracts';

/** Trusted synchronous installation composition; never serialized configuration. */
export type BookingCommunicationPresentationFactory = (
  input: Readonly<{
    topic: BookingCommunicationTopic;
    recipientKind: BookingCommunicationRecipientKind;
    locale: BookingCommunicationLocale;
    commercialTerms?: BookingPublicCommercialTerms;
  }>
) =>
  | Readonly<{
      template: BookingCommunicationTemplate;
      additionalVariables: BookingCommunicationVariableValues;
    }>
  | undefined;

export type BookingCommunicationTemplateResolver = (
  metadata: Readonly<{
    templateId: string;
    templateVersion: number;
    topic: BookingCommunicationTopic;
    recipientKind: BookingCommunicationRecipientKind;
    locale: BookingCommunicationLocale;
    templateHash: string;
  }>
) => BookingCommunicationTemplate | undefined;

/** Guard resolved sources against the complete immutable persisted identity. */
export function resolveBookingCommunicationPresentationTemplate(
  metadata: Parameters<BookingCommunicationTemplateResolver>[0],
  resolver: BookingCommunicationTemplateResolver | undefined,
  fallback: () => BookingCommunicationTemplate
): BookingCommunicationTemplate {
  const candidate = resolver?.(Object.freeze({ ...metadata }));
  const template = assertBookingCommunicationTemplate(
    candidate === undefined ? fallback() : candidate
  );
  if (
    template.templateId !== metadata.templateId ||
    template.templateVersion !== metadata.templateVersion ||
    template.topic !== metadata.topic ||
    template.recipientKind !== metadata.recipientKind ||
    template.locale !== metadata.locale ||
    template.templateHash !== metadata.templateHash ||
    template.sourceHash !== metadata.templateHash
  ) {
    throw new TypeError('Booking communication template metadata mismatch.');
  }
  return template;
}
