import { describe, expect, it } from 'vitest';
import { getBookingCommunicationTemplate } from '@carlinacms/module-booking/server/communication-catalogue';
import {
  renderBookingCommunication,
  restoreBookingRenderedCommunication
} from '@carlinacms/module-booking/server/communication-renderer';
import { BOOKING_SCHEDULED_COMMUNICATION_CATALOGUE } from '@carlinacms/module-booking/server/scheduled-communication-catalogue';

describe('scheduled Booking email content', () => {
  it.each(['pl', 'en', 'de'] as const)(
    'keeps historical %s reminder versions unchanged and selects v3 explicitly',
    (locale) => {
      expect(
        getBookingCommunicationTemplate('payment-reminder', locale)
          .templateVersion
      ).toBe(2);
      expect(
        getBookingCommunicationTemplate('payment-reminder', locale, 'guest', 1)
          .bodyFormat
      ).toBeUndefined();
      const current = getBookingCommunicationTemplate(
        'payment-reminder',
        locale,
        'guest',
        3
      );
      expect(current.variables).toContain('transferInstructions');
      expect(current.bodyFormat).toBe('text-html-v1');
    }
  );

  it.each(BOOKING_SCHEDULED_COMMUNICATION_CATALOGUE)(
    'restores exact scheduled text/HTML for $topic/$locale',
    (template) => {
      const variables = Object.fromEntries(
        template.variables.map((name) => [name, `${name}-value`])
      );
      variables.transferInstructions &&=
        'Example bank\nPL00 0000 0000\nUse the supplied reference';
      variables.arrivalInstructions &&=
        'Use the side entrance.\nContact the host for assistance.';
      const rendered = renderBookingCommunication(template, variables);
      expect(rendered.html).toBeDefined();
      expect(
        restoreBookingRenderedCommunication(
          template,
          rendered.subject,
          rendered.text,
          rendered.renderedHash
        )
      ).toEqual(rendered);
      for (const value of Object.values(variables))
        expect(rendered.text).toContain(value);
      expect(() =>
        restoreBookingRenderedCommunication(
          template,
          rendered.subject,
          rendered.text,
          '0'.repeat(64)
        )
      ).toThrow();
    }
  );

  it('escapes guest access details in HTML and never introduces a payment demand into arrival instructions', () => {
    const template = getBookingCommunicationTemplate(
      'arrival-instructions',
      'en'
    );
    const variables = Object.fromEntries(
      template.variables.map((name) => [name, `${name}-value`])
    );
    variables.checkInTime = '14:00';
    variables.checkOutTime = '11:00';
    variables.arrivalInstructions = '<script>private fixture</script> & "test"';
    variables.keySafePin = '7921';
    const rendered = renderBookingCommunication(template, variables);
    expect(rendered.text).toContain('from 14:00');
    expect(rendered.text).toContain('by 11:00');
    expect(rendered.text).toContain('7921');
    expect(rendered.html).toContain('&lt;script&gt;');
    expect(rendered.html).not.toContain('<script>');
    expect(rendered.text).not.toMatch(/balance|pay now|payment deadline/iu);
  });
});
