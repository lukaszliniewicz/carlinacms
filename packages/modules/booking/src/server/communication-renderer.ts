import {
  BOOKING_COMMUNICATION_MAX_METADATA_BYTES,
  BOOKING_COMMUNICATION_MAX_HTML_BYTES,
  BOOKING_COMMUNICATION_MAX_RENDERED_CANONICAL_BYTES,
  BOOKING_COMMUNICATION_MAX_SUBJECT_BYTES,
  BOOKING_COMMUNICATION_MAX_TEXT_BYTES,
  BOOKING_COMMUNICATION_MAX_VARIABLE_VALUE_BYTES,
  BOOKING_COMMUNICATION_RENDERED_HASH_DOMAIN,
  assertBookingCommunicationTemplate,
  isBookingCommunicationLocale,
  isBookingCommunicationRecipientKind,
  isBookingCommunicationTopic,
  bookingCommunicationInternals,
  bookingCommunicationTopicRecipientKind,
  fail,
  plainRecord,
  type BookingCommunicationTemplate,
  type BookingCommunicationTemplateExpectation,
  type BookingCommunicationVariableValues,
  type BookingRenderedCommunication
} from './communication-contracts';
import { renderBookingEmailHtmlV1 } from './communication-email-html';

function validateExpectation(
  value: unknown
): BookingCommunicationTemplateExpectation | undefined {
  if (value === undefined) return undefined;
  if (!plainRecord(value)) {
    fail(
      'template-metadata-mismatch',
      'Template expectation must be a plain record.'
    );
  }
  const allowed = new Set([
    'templateId',
    'templateVersion',
    'locale',
    'topic',
    'recipientKind',
    'templateHash',
    'sourceHash'
  ]);
  if (
    Reflect.ownKeys(value).some(
      (key) => typeof key !== 'string' || !allowed.has(key)
    )
  ) {
    fail(
      'template-metadata-mismatch',
      'Template expectation has unsupported fields.'
    );
  }
  return value as unknown as BookingCommunicationTemplateExpectation;
}

function validateExpectedMetadata(
  template: BookingCommunicationTemplate,
  expected: BookingCommunicationTemplateExpectation | undefined
): void {
  if (!expected) return;
  const pairs: readonly [
    keyof BookingCommunicationTemplateExpectation,
    unknown
  ][] = [
    ['templateId', template.templateId],
    ['templateVersion', template.templateVersion],
    ['locale', template.locale],
    ['topic', template.topic],
    ['recipientKind', template.recipientKind],
    ['templateHash', template.templateHash],
    ['sourceHash', template.sourceHash]
  ];
  for (const [key, actual] of pairs) {
    const required = expected[key];
    if (required !== undefined && required !== actual) {
      fail(
        'template-metadata-mismatch',
        `Template metadata ${key} does not match.`
      );
    }
  }
  if (
    expected.templateHash !== undefined &&
    expected.sourceHash !== undefined &&
    expected.templateHash !== expected.sourceHash
  ) {
    fail(
      'template-metadata-mismatch',
      'Template expectation hashes do not match.'
    );
  }
}

function variablesRecord(
  template: BookingCommunicationTemplate,
  value: unknown
): BookingCommunicationVariableValues {
  if (!plainRecord(value)) {
    fail('invalid-variables', 'Rendered variables must be a plain record.');
  }
  const keys = Reflect.ownKeys(value);
  if (keys.some((key) => typeof key !== 'string')) {
    fail(
      'invalid-variables',
      'Rendered variables must not contain symbol keys.'
    );
  }
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (
    keys.some((key) => {
      const descriptor = descriptors[key as string];
      return (
        !descriptor ||
        descriptor.enumerable !== true ||
        descriptor.get !== undefined ||
        descriptor.set !== undefined
      );
    })
  ) {
    fail(
      'invalid-variables',
      'Rendered variables must contain plain data fields.'
    );
  }
  const expected = new Set(template.variables);
  const actual = keys as string[];
  for (const key of actual) {
    if (!expected.has(key))
      fail('extra-variable', `Rendered variable "${key}" is not declared.`);
  }
  for (const key of template.variables) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) {
      fail('missing-variable', `Rendered variable "${key}" is missing.`);
    }
  }
  const normalized: Record<string, string> = {};
  for (const key of template.variables) {
    const current = value[key];
    if (
      typeof current !== 'string' ||
      current.length > BOOKING_COMMUNICATION_MAX_VARIABLE_VALUE_BYTES ||
      current.trim() !== current ||
      bookingCommunicationInternals.BODY_CONTROL.test(current) ||
      Buffer.byteLength(current, 'utf8') >
        BOOKING_COMMUNICATION_MAX_VARIABLE_VALUE_BYTES
    ) {
      fail(
        'invalid-variable-value',
        `Rendered variable "${key}" is invalid or exceeds its bound.`
      );
    }
    normalized[key] = current;
  }
  return Object.freeze(normalized);
}

function interpolate(
  template: string,
  variables: BookingCommunicationVariableValues
): string {
  return template.replace(
    bookingCommunicationInternals.PLACEHOLDER,
    (_match, key: string) => variables[key]!
  );
}

function renderHash(
  template:
    BookingCommunicationTemplate | BookingRenderedCommunication['metadata'],
  subject: string,
  text: string,
  html?: string
): string {
  const canonical = JSON.stringify({
    locale: template.locale,
    recipientKind: template.recipientKind,
    renderedSubject: subject,
    renderedText: text,
    ...(html === undefined ? {} : { renderedHtml: html }),
    sourceHash: template.sourceHash,
    templateHash: template.templateHash,
    templateId: template.templateId,
    templateVersion: template.templateVersion,
    topic: template.topic,
    variables: [...template.variables].sort()
  });
  if (
    Buffer.byteLength(canonical, 'utf8') >
    BOOKING_COMMUNICATION_MAX_RENDERED_CANONICAL_BYTES
  ) {
    fail(
      'template-too-large',
      'Rendered communication metadata exceeds its bound.'
    );
  }
  return bookingCommunicationInternals.hash(
    BOOKING_COMMUNICATION_RENDERED_HASH_DOMAIN,
    canonical
  );
}

/**
 * Render a provider-neutral message from a validated template. Plain text is
 * always present; text-html-v1 also generates a bounded equivalent HTML body.
 * `expected` is optional integrity fencing for workers that resolved a
 * template earlier and must not silently render a different version.
 */
export function renderBookingCommunication(
  templateInput: unknown,
  valuesInput: unknown,
  expectedInput?: unknown
): BookingRenderedCommunication {
  const template = assertBookingCommunicationTemplate(templateInput);
  const expected = validateExpectation(expectedInput);
  validateExpectedMetadata(template, expected);
  const values = variablesRecord(template, valuesInput);
  const subject = interpolate(template.subjectTemplate, values);
  const text = interpolate(template.textTemplate, values);
  if (
    Buffer.byteLength(subject, 'utf8') >
      BOOKING_COMMUNICATION_MAX_SUBJECT_BYTES ||
    Buffer.byteLength(text, 'utf8') > BOOKING_COMMUNICATION_MAX_TEXT_BYTES ||
    bookingCommunicationInternals.SUBJECT_CONTROL.test(subject) ||
    bookingCommunicationInternals.BODY_CONTROL.test(text)
  ) {
    fail(
      'template-too-large',
      'Rendered subject or body exceeds its safe bound.'
    );
  }
  const metadata = Object.freeze({
    templateId: template.templateId,
    templateVersion: template.templateVersion,
    locale: template.locale,
    topic: template.topic,
    recipientKind: template.recipientKind,
    templateHash: template.templateHash,
    sourceHash: template.sourceHash,
    variables: Object.freeze([...template.variables])
  });
  const html =
    template.bodyFormat === 'text-html-v1'
      ? renderBookingEmailHtmlV1(template.locale, subject, text)
      : undefined;
  if (
    html !== undefined &&
    Buffer.byteLength(html, 'utf8') > BOOKING_COMMUNICATION_MAX_HTML_BYTES
  ) {
    fail('template-too-large', 'Rendered HTML exceeds its safe bound.');
  }
  const renderedHash = renderHash(template, subject, text, html);
  return Object.freeze({
    metadata,
    subject,
    text,
    ...(html === undefined ? {} : { html }),
    renderedHash
  });
}

/** Rehydrate both alternatives from the exact persisted template/text snapshot. */
export function restoreBookingRenderedCommunication(
  templateInput: unknown,
  subjectInput: unknown,
  textInput: unknown,
  renderedHashInput: unknown
): BookingRenderedCommunication {
  const template = assertBookingCommunicationTemplate(templateInput);
  if (
    !validRenderedText(
      subjectInput,
      BOOKING_COMMUNICATION_MAX_SUBJECT_BYTES,
      true
    ) ||
    !validRenderedText(textInput, BOOKING_COMMUNICATION_MAX_TEXT_BYTES, false)
  ) {
    fail('invalid-rendered', 'Rendered communication fields are invalid.');
  }
  const html =
    template.bodyFormat === 'text-html-v1'
      ? renderBookingEmailHtmlV1(template.locale, subjectInput, textInput)
      : undefined;
  return assertBookingRenderedCommunication({
    metadata: {
      templateId: template.templateId,
      templateVersion: template.templateVersion,
      locale: template.locale,
      topic: template.topic,
      recipientKind: template.recipientKind,
      templateHash: template.templateHash,
      sourceHash: template.sourceHash,
      variables: [...template.variables]
    },
    subject: subjectInput,
    text: textInput,
    ...(html === undefined ? {} : { html }),
    renderedHash: renderedHashInput
  });
}

export function bookingCommunicationRenderedHash(rendered: unknown): string {
  return assertBookingRenderedCommunication(rendered).renderedHash;
}

function exactDataKeys(
  value: Record<string, unknown>,
  expected: readonly string[]
): boolean {
  const expectedSet = new Set(expected);
  const keys = Reflect.ownKeys(value);
  if (
    keys.length !== expected.length ||
    keys.some((key) => typeof key !== 'string' || !expectedSet.has(key))
  )
    return false;
  return keys.every((key) => {
    if (typeof key !== 'string') return false;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return (
      descriptor?.enumerable === true &&
      descriptor.get === undefined &&
      descriptor.set === undefined
    );
  });
}

function normalizedRenderedMetadata(
  value: unknown
): BookingRenderedCommunication['metadata'] {
  if (
    !plainRecord(value) ||
    !exactDataKeys(value, [
      'templateId',
      'templateVersion',
      'locale',
      'topic',
      'recipientKind',
      'templateHash',
      'sourceHash',
      'variables'
    ])
  )
    fail('invalid-rendered', 'Rendered communication metadata is invalid.');
  const candidate = value;
  const identifier = /^[a-z][A-Za-z0-9_]*$/u;
  if (
    typeof candidate.templateId !== 'string' ||
    Buffer.byteLength(candidate.templateId, 'utf8') > 128 ||
    !/^[a-z][a-z0-9.-]*$/u.test(candidate.templateId) ||
    typeof candidate.templateVersion !== 'number' ||
    !Number.isSafeInteger(candidate.templateVersion) ||
    candidate.templateVersion < 1 ||
    candidate.templateVersion > 2_147_483_647 ||
    !isBookingCommunicationLocale(candidate.locale) ||
    !isBookingCommunicationTopic(candidate.topic) ||
    !isBookingCommunicationRecipientKind(candidate.recipientKind) ||
    candidate.recipientKind !==
      bookingCommunicationTopicRecipientKind(candidate.topic) ||
    typeof candidate.templateHash !== 'string' ||
    !bookingCommunicationInternals.HASH.test(candidate.templateHash) ||
    typeof candidate.sourceHash !== 'string' ||
    !bookingCommunicationInternals.HASH.test(candidate.sourceHash) ||
    candidate.sourceHash !== candidate.templateHash ||
    !Array.isArray(candidate.variables) ||
    candidate.variables.length > 32 ||
    candidate.variables.some(
      (item) =>
        typeof item !== 'string' ||
        Buffer.byteLength(item, 'utf8') > 64 ||
        !identifier.test(item)
    ) ||
    new Set(candidate.variables).size !== candidate.variables.length
  ) {
    fail('invalid-rendered', 'Rendered communication metadata is invalid.');
  }
  const metadata = {
    templateId: candidate.templateId,
    templateVersion: candidate.templateVersion,
    locale: candidate.locale,
    topic: candidate.topic,
    recipientKind: candidate.recipientKind,
    templateHash: candidate.templateHash,
    sourceHash: candidate.sourceHash,
    variables: Object.freeze([...candidate.variables].sort())
  } satisfies BookingRenderedCommunication['metadata'];
  if (
    Buffer.byteLength(JSON.stringify(metadata), 'utf8') >
    BOOKING_COMMUNICATION_MAX_METADATA_BYTES
  ) {
    fail(
      'invalid-rendered',
      'Rendered communication metadata exceeds its bound.'
    );
  }
  return Object.freeze(metadata);
}

function validRenderedText(
  value: unknown,
  maximumBytes: number,
  subject: boolean
): value is string {
  const controls = subject
    ? bookingCommunicationInternals.SUBJECT_CONTROL
    : bookingCommunicationInternals.BODY_CONTROL;
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.trim() === value &&
    Buffer.byteLength(value, 'utf8') <= maximumBytes &&
    !bookingCommunicationInternals.hasLoneSurrogate(value) &&
    !controls.test(value)
  );
}

/** Validate a persisted/provider-bound snapshot before a worker trusts it. */
export function assertBookingRenderedCommunication(
  rendered: unknown
): BookingRenderedCommunication {
  if (
    !plainRecord(rendered) ||
    !exactDataKeys(rendered, [
      'metadata',
      'subject',
      'text',
      ...(Object.prototype.hasOwnProperty.call(rendered, 'html')
        ? ['html']
        : []),
      'renderedHash'
    ])
  )
    fail('invalid-rendered', 'Rendered communication is invalid.');
  const metadata = normalizedRenderedMetadata(rendered.metadata);
  if (
    !validRenderedText(
      rendered.subject,
      BOOKING_COMMUNICATION_MAX_SUBJECT_BYTES,
      true
    ) ||
    !validRenderedText(
      rendered.text,
      BOOKING_COMMUNICATION_MAX_TEXT_BYTES,
      false
    ) ||
    (Object.prototype.hasOwnProperty.call(rendered, 'html') &&
      !validRenderedText(
        rendered.html,
        BOOKING_COMMUNICATION_MAX_HTML_BYTES,
        false
      )) ||
    typeof rendered.renderedHash !== 'string' ||
    !bookingCommunicationInternals.HASH.test(rendered.renderedHash)
  ) {
    fail('invalid-rendered', 'Rendered communication fields are invalid.');
  }
  const canonical = JSON.stringify({
    locale: metadata.locale,
    recipientKind: metadata.recipientKind,
    renderedSubject: rendered.subject,
    renderedText: rendered.text,
    ...(rendered.html === undefined ? {} : { renderedHtml: rendered.html }),
    sourceHash: metadata.sourceHash,
    templateHash: metadata.templateHash,
    templateId: metadata.templateId,
    templateVersion: metadata.templateVersion,
    topic: metadata.topic,
    variables: [...metadata.variables]
  });
  if (
    Buffer.byteLength(canonical, 'utf8') >
    BOOKING_COMMUNICATION_MAX_RENDERED_CANONICAL_BYTES
  ) {
    fail(
      'template-too-large',
      'Rendered communication metadata exceeds its bound.'
    );
  }
  const expectedHash = bookingCommunicationInternals.hash(
    BOOKING_COMMUNICATION_RENDERED_HASH_DOMAIN,
    canonical
  );
  if (rendered.renderedHash !== expectedHash) {
    fail(
      'rendered-hash-mismatch',
      'Rendered communication hash does not match its snapshot.'
    );
  }
  return Object.freeze({
    metadata,
    subject: rendered.subject,
    text: rendered.text,
    ...(rendered.html === undefined ? {} : { html: rendered.html as string }),
    renderedHash: expectedHash
  });
}
