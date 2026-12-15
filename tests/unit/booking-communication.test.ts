// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import emailTemplateHashes from '../fixtures/booking-email-template-hashes.json';
import {
  BOOKING_COMMUNICATION_CATALOGUE,
  BOOKING_COMMUNICATION_LEGACY_CATALOGUE,
  BOOKING_COMMUNICATION_LOCALES,
  BOOKING_COMMUNICATION_MAX_SUBJECT_BYTES,
  BOOKING_COMMUNICATION_MAX_TEXT_BYTES,
  BOOKING_COMMUNICATION_MAX_VARIABLE_VALUE_BYTES,
  BOOKING_COMMUNICATION_TOPICS,
  assertBookingRenderedCommunication,
  bookingCommunicationRenderedHash,
  createBookingCommunicationTemplate,
  getBookingCommunicationTemplate,
  renderBookingCommunication,
  restoreBookingRenderedCommunication,
  type BookingCommunicationTemplate,
  type BookingCommunicationTemplateInput
} from '@carlinacms/module-booking/server/communication';

function values(
  template: BookingCommunicationTemplate
): Record<string, string> {
  return Object.fromEntries(
    template.variables.map((name) => [name, `${name}-value`])
  ) as Record<string, string>;
}

function source(
  template: BookingCommunicationTemplate
): BookingCommunicationTemplateInput {
  const {
    templateHash: _templateHash,
    sourceHash: _sourceHash,
    ...withoutHashes
  } = template;
  return withoutHashes;
}

describe('Booking communication catalogue and renderer', () => {
  it('contains every closed topic/recipient pair in German, English, and Polish', () => {
    expect(BOOKING_COMMUNICATION_CATALOGUE).toHaveLength(
      BOOKING_COMMUNICATION_TOPICS.length * BOOKING_COMMUNICATION_LOCALES.length
    );
    expect(
      BOOKING_COMMUNICATION_CATALOGUE.map(
        (item) => `${item.topic}:${item.locale}:${item.recipientKind}`
      ).sort()
    ).toEqual([
      'arrival-instructions:de:guest',
      'arrival-instructions:en:guest',
      'arrival-instructions:pl:guest',
      'payment-overdue-internal-notification:de:internal',
      'payment-overdue-internal-notification:en:internal',
      'payment-overdue-internal-notification:pl:internal',
      'payment-reminder:de:guest',
      'payment-reminder:en:guest',
      'payment-reminder:pl:guest',
      'reservation-cancellation-internal-notification:de:internal',
      'reservation-cancellation-internal-notification:en:internal',
      'reservation-cancellation-internal-notification:pl:internal',
      'reservation-cancellation:de:guest',
      'reservation-cancellation:en:guest',
      'reservation-cancellation:pl:guest',
      'reservation-confirmation:de:guest',
      'reservation-confirmation:en:guest',
      'reservation-confirmation:pl:guest',
      'reservation-internal-notification:de:internal',
      'reservation-internal-notification:en:internal',
      'reservation-internal-notification:pl:internal'
    ]);
  });

  it('renders deterministic deep-frozen metadata and hashes', () => {
    const template = getBookingCommunicationTemplate(
      'reservation-confirmation',
      'en'
    );
    const first = renderBookingCommunication(template, values(template));
    const second = renderBookingCommunication(template, values(template));

    expect(second).toEqual(first);
    expect(first.renderedHash).toMatch(/^[0-9a-f]{64}$/u);
    expect(bookingCommunicationRenderedHash(first)).toBe(first.renderedHash);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.metadata)).toBe(true);
    expect(Object.isFrozen(first.metadata.variables)).toBe(true);
    expect(first.metadata.templateHash).toBe(template.templateHash);
    expect(first.metadata.sourceHash).toBe(template.sourceHash);
    expect(first.text).not.toContain('{{');
  });

  it('renders localized payment follow-ups with their closed audiences', () => {
    const reminder = getBookingCommunicationTemplate(
      'payment-reminder',
      'pl',
      'guest'
    );
    const renderedReminder = renderBookingCommunication(reminder, {
      arrivalDate: '12 września 2026',
      amountDue: '1 250,00 zł',
      departureDate: '16 września 2026',
      guestName: 'Alicja Gość',
      paymentDeadline: '2 września 2026, 18:00',
      paymentReference: 'VC-1234567890',
      resourceName: 'Seaside Villa'
    });
    expect(renderedReminder.subject).toBe(
      'Przypomnienie o płatności: VC-1234567890'
    );
    expect(renderedReminder.text).toContain('Kwota do zapłaty: 1 250,00 zł');
    expect(renderedReminder.text).toContain('Tytuł przelewu: VC-1234567890');

    const escalation = getBookingCommunicationTemplate(
      'payment-overdue-internal-notification',
      'de',
      'internal'
    );
    const renderedEscalation = renderBookingCommunication(escalation, {
      arrivalDate: '12.09.2026',
      amountDue: '1.250,00 PLN',
      departureDate: '16.09.2026',
      guestEmail: 'guest@example.com',
      guestName: 'Alicja Gość',
      paymentDeadline: '02.09.2026, 18:00',
      paymentReference: 'VC-1234567890',
      resourceName: 'Seaside Villa'
    });
    expect(renderedEscalation.subject).toBe(
      'Zahlungsfrist abgelaufen: VC-1234567890'
    );
    expect(renderedEscalation.text).toContain(
      'E-Mail des Gastes: guest@example.com'
    );
    expect(() =>
      getBookingCommunicationTemplate('payment-reminder', 'en', 'internal')
    ).toThrow(/recipient kind/u);
  });

  it('requires exactly the declared variables and rejects unknown placeholders', () => {
    const template = getBookingCommunicationTemplate(
      'reservation-confirmation',
      'en'
    );
    const complete = values(template);
    const missing = { ...complete };
    delete missing[template.variables[0]!];
    expect(() => renderBookingCommunication(template, missing)).toThrow(
      /missing/u
    );
    expect(() =>
      renderBookingCommunication(template, { ...complete, unexpected: 'x' })
    ).toThrow(/not declared/u);

    expect(() =>
      createBookingCommunicationTemplate({
        ...source(template),
        textTemplate: 'Hello {{unknown}}',
        variables: ['guestName']
      })
    ).toThrow(/placeholder|declared/u);
    expect(() =>
      createBookingCommunicationTemplate({
        ...source(template),
        variables: [...template.variables, template.variables[0]!]
      })
    ).toThrow(/more than once/u);
  });

  it('rejects template metadata, version, and hash mismatches', () => {
    const template = getBookingCommunicationTemplate(
      'reservation-confirmation',
      'en'
    );
    const complete = values(template);
    expect(() =>
      createBookingCommunicationTemplate({
        ...source(template),
        templateHash: 'a'.repeat(64)
      })
    ).toThrow(/hash/iu);
    expect(() =>
      renderBookingCommunication(template, complete, { templateVersion: 3 })
    ).toThrow(/metadata/u);
    expect(() =>
      renderBookingCommunication({ ...template, templateVersion: 3 }, complete)
    ).toThrow(/hash/u);
    expect(() =>
      renderBookingCommunication(template, complete, {
        templateHash: 'a'.repeat(64),
        sourceHash: 'b'.repeat(64)
      })
    ).toThrow(/hash/iu);
  });

  it('keeps a rendered snapshot unchanged when a later template changes', () => {
    const template = getBookingCommunicationTemplate(
      'reservation-confirmation',
      'en'
    );
    const oldRendered = renderBookingCommunication(template, values(template));
    const changed = createBookingCommunicationTemplate({
      ...source(template),
      textTemplate: `${template.textTemplate}\nA later code-owned revision.`
    });
    const newRendered = renderBookingCommunication(changed, values(changed));

    expect(oldRendered.text).not.toContain('later code-owned revision');
    expect(newRendered.text).toContain('later code-owned revision');
    expect(newRendered.renderedHash).not.toBe(oldRendered.renderedHash);
    expect(oldRendered.metadata.templateHash).not.toBe(changed.templateHash);
  });

  it('strictly validates rehydrated snapshots before dispatch', () => {
    const template = getBookingCommunicationTemplate(
      'reservation-confirmation',
      'en'
    );
    const rendered = renderBookingCommunication(template, values(template));

    expect(
      assertBookingRenderedCommunication(JSON.parse(JSON.stringify(rendered)))
    ).toEqual(rendered);
    expect(() =>
      assertBookingRenderedCommunication({ ...rendered, unexpected: true })
    ).toThrow(/invalid/u);
    expect(() =>
      assertBookingRenderedCommunication({
        ...rendered,
        metadata: {
          ...rendered.metadata,
          variables: [
            ...rendered.metadata.variables,
            rendered.metadata.variables[0]!
          ]
        }
      })
    ).toThrow(/invalid/u);
    expect(() =>
      assertBookingRenderedCommunication({
        ...rendered,
        subject: `${rendered.subject}!`
      })
    ).toThrow(/hash/u);
  });

  it('enforces safe control-character, URL, and byte-size boundaries', () => {
    const template = getBookingCommunicationTemplate(
      'reservation-confirmation',
      'en'
    );
    const complete = values(template);
    expect(() =>
      createBookingCommunicationTemplate({
        ...source(template),
        subjectTemplate: `Subject\n{{reservationReference}}`
      })
    ).toThrow(/invalid/u);
    expect(() =>
      createBookingCommunicationTemplate({
        ...source(template),
        textTemplate: `https://example.test/{{reservationReference}}`
      })
    ).toThrow(/invalid/u);
    expect(() =>
      renderBookingCommunication(template, {
        ...complete,
        [template.variables[0]!]: '\u0001'
      })
    ).toThrow(/invalid|exceeds/u);
    const literalUserText = renderBookingCommunication(template, {
      ...complete,
      resourceName:
        'Villa <A> — https://example.test is part of its registered label'
    });
    expect(assertBookingRenderedCommunication(literalUserText)).toEqual(
      literalUserText
    );
    expect(() =>
      renderBookingCommunication(template, {
        ...complete,
        [template.variables[0]!]: 'x'.repeat(
          BOOKING_COMMUNICATION_MAX_VARIABLE_VALUE_BYTES + 1
        )
      })
    ).toThrow(/invalid|exceeds/u);
    expect(() =>
      createBookingCommunicationTemplate({
        ...source(template),
        subjectTemplate: `${'x'.repeat(BOOKING_COMMUNICATION_MAX_SUBJECT_BYTES)}{{reservationReference}}`
      })
    ).toThrow(/invalid|exceeds/u);
    expect(() =>
      createBookingCommunicationTemplate({
        ...source(template),
        textTemplate: `${'x'.repeat(BOOKING_COMMUNICATION_MAX_TEXT_BYTES)}{{reservationReference}}`
      })
    ).toThrow(/invalid|exceeds/u);
  });

  it.each(BOOKING_COMMUNICATION_CATALOGUE)(
    'keeps every fact in both alternatives: $topic $locale',
    (template) => {
      const rendered = renderBookingCommunication(template, values(template));
      expect(template.templateVersion).toBe(
        template.topic === 'arrival-instructions' ? 1 : 2
      );
      expect(template.bodyFormat).toBe('text-html-v1');
      expect(rendered.html).toBeDefined();
      const document = new DOMParser().parseFromString(
        rendered.html!,
        'text/html'
      );
      expect(document.documentElement.lang).toBe(template.locale);
      expect(document.querySelector('h1')?.textContent).toBe(
        rendered.subject.split(': ')[0]
      );
      const visibleContent = document.body.textContent!.replace(/\s+/gu, ' ');
      for (const line of rendered.text.split('\n').filter(Boolean)) {
        // Adjacent table cells preserve labels and values; no fact is omitted.
        const words = line.split(/\s+/gu);
        for (const word of words) expect(visibleContent).toContain(word);
      }
      expect(
        document.querySelector('script,style,img,iframe,form,a,link')
      ).toBeNull();
      expect(
        document.querySelector('table[role="presentation"]')
      ).not.toBeNull();
      expect(
        restoreBookingRenderedCommunication(
          template,
          rendered.subject,
          rendered.text,
          rendered.renderedHash
        )
      ).toEqual(rendered);
    }
  );

  it('escapes user values into text without creating tags, attributes or requests', () => {
    const template = getBookingCommunicationTemplate(
      'reservation-confirmation',
      'pl'
    );
    const guestName =
      '<img src="https://evil.invalid/pixel" onerror="alert(1)"> & O\'Connor';
    const rendered = renderBookingCommunication(template, {
      ...values(template),
      guestName
    });
    const document = new DOMParser().parseFromString(
      rendered.html!,
      'text/html'
    );
    expect(document.querySelector('img,[onerror]')).toBeNull();
    expect(document.body.textContent).toContain(guestName);
    expect(rendered.text).toContain(guestName);
    expect(rendered.html).toContain('&lt;img');
    expect(() =>
      assertBookingRenderedCommunication({
        ...rendered,
        html: rendered.html + '<p>Changed</p>'
      })
    ).toThrow(/hash/u);
    const { html: _html, ...withoutHtml } = rendered;
    expect(() => assertBookingRenderedCommunication(withoutHtml)).toThrow(
      /hash/u
    );
  });

  it('preserves all legacy template sources and plain-only rendered snapshots', () => {
    expect(BOOKING_COMMUNICATION_LEGACY_CATALOGUE).toHaveLength(18);
    for (const template of BOOKING_COMMUNICATION_LEGACY_CATALOGUE) {
      expect(
        getBookingCommunicationTemplate(
          template.topic,
          template.locale,
          template.recipientKind,
          1
        )
      ).toEqual(template);
      expect(template).not.toHaveProperty('bodyFormat');
      const rendered = renderBookingCommunication(template, values(template));
      expect(rendered).not.toHaveProperty('html');
      expect(
        restoreBookingRenderedCommunication(
          template,
          rendered.subject,
          rendered.text,
          rendered.renderedHash
        )
      ).toEqual(rendered);
      const current = getBookingCommunicationTemplate(
        template.topic,
        template.locale,
        template.recipientKind
      );
      expect(current.subjectTemplate).toBe(template.subjectTemplate);
      expect(current.textTemplate).toBe(template.textTemplate);
      expect(current.templateHash).not.toBe(template.templateHash);
    }
    expect(() =>
      getBookingCommunicationTemplate(
        'reservation-confirmation',
        'en',
        'guest',
        999
      )
    ).toThrow(/not catalogued/u);
  });

  it.each([undefined, null, 'html', '', 2])(
    'rejects an explicit unsupported body format: %s',
    (bodyFormat) => {
      const template = getBookingCommunicationTemplate(
        'reservation-confirmation',
        'en',
        'guest',
        1
      );
      expect(() =>
        createBookingCommunicationTemplate({
          ...source(template),
          bodyFormat
        } as unknown as BookingCommunicationTemplateInput)
      ).toThrow();
    }
  );

  it('pins legacy compatibility and immutable HTML presentation hashes', () => {
    const fixtures = emailTemplateHashes as {
      topic: BookingCommunicationTemplate['topic'];
      locale: BookingCommunicationTemplate['locale'];
      legacyTemplateHash: string;
      legacyRenderedHash: string;
      htmlRenderedHash: string;
    }[];
    for (const fixture of fixtures) {
      const old = getBookingCommunicationTemplate(
        fixture.topic,
        fixture.locale,
        undefined,
        1
      );
      const current = getBookingCommunicationTemplate(
        fixture.topic,
        fixture.locale
      );
      expect(old.templateHash).toBe(fixture.legacyTemplateHash);
      expect(renderBookingCommunication(old, values(old)).renderedHash).toBe(
        fixture.legacyRenderedHash
      );
      expect(
        renderBookingCommunication(current, values(current)).renderedHash
      ).toBe(fixture.htmlRenderedHash);
    }
  });
});
