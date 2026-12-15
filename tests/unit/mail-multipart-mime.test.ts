import nodemailer from 'nodemailer';
import type { SendMailOptions } from 'nodemailer';
import { expect, it } from 'vitest';
import type { TransactionalMailDeliveryRequest } from '@carlinacms/core/mail-delivery';
import { createSmtpMailDelivery } from '@carlinacms/sveltekit/server/mail';

interface MimePart {
  headers: Map<string, string>;
  body: string;
}

function parseHeaders(source: string): Map<string, string> {
  const headers = new Map<string, string>();
  for (const line of source.replace(/\r?\n[\t ]+/gu, ' ').split(/\r?\n/u)) {
    const separator = line.indexOf(':');
    if (separator < 1) continue;
    headers.set(
      line.slice(0, separator).toLowerCase(),
      line.slice(separator + 1).trim()
    );
  }
  return headers;
}

function decodeHeader(source: string): string {
  return source.replace(
    /=\?([^?]+)\?([bq])\?([^?]*)\?=/giu,
    (_word, charset: string, encoding: string, data: string) => {
      let bytes: Uint8Array;
      if (encoding.toLowerCase() === 'b') {
        bytes = Buffer.from(data, 'base64');
      } else {
        const decoded = data
          .replace(/_/gu, ' ')
          .replace(/=([a-f\d]{2})/giu, (_hex, value: string) =>
            String.fromCharCode(Number.parseInt(value, 16))
          );
        bytes = Uint8Array.from(decoded, (character) =>
          character.charCodeAt(0)
        );
      }
      return new TextDecoder(charset, { fatal: true }).decode(bytes);
    }
  );
}

function decodeQuotedPrintable(source: string): string {
  const unfolded = source.replace(/=\r?\n/gu, '');
  const binary = unfolded.replace(/=([a-f\d]{2})/giu, (_hex, value: string) =>
    String.fromCharCode(Number.parseInt(value, 16))
  );
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

function parseMultipartAlternative(message: string): {
  headers: Map<string, string>;
  parts: MimePart[];
} {
  const headerEnd = message.indexOf('\r\n\r\n');
  expect(headerEnd).toBeGreaterThanOrEqual(0);
  const headers = parseHeaders(message.slice(0, headerEnd));
  const boundary = /boundary="?([^";\s]+)"?/iu.exec(
    headers.get('content-type') ?? ''
  )?.[1];
  expect(boundary).toBeDefined();

  const parts = message
    .slice(headerEnd + 4)
    .split(`--${boundary}`)
    .slice(1)
    .filter((segment) => !segment.startsWith('--'))
    .map((segment) => {
      const normalized = segment.replace(/^\r?\n/u, '').replace(/\r?\n$/u, '');
      const partHeaderEnd = normalized.indexOf('\r\n\r\n');
      expect(partHeaderEnd).toBeGreaterThanOrEqual(0);
      return {
        headers: parseHeaders(normalized.slice(0, partHeaderEnd)),
        body: normalized.slice(partHeaderEnd + 4)
      };
    });

  return { headers, parts };
}

function decodePart(part: MimePart): string {
  const body = part.body.replace(/\r?\n$/u, '');
  if (
    part.headers.get('content-transfer-encoding')?.toLowerCase() ===
    'quoted-printable'
  ) {
    return decodeQuotedPrintable(body);
  }
  throw new Error('Unexpected MIME transfer encoding.');
}

it('compiles transactional HTML as ordered UTF-8 multipart/alternative MIME', async () => {
  const streamTransport = nodemailer.createTransport({
    streamTransport: true,
    buffer: true
  });
  let message: Buffer | undefined;
  let sentOptions: SendMailOptions | undefined;
  const transport = {
    async sendMail(options: SendMailOptions): Promise<unknown> {
      sentOptions = options;
      const info = await streamTransport.sendMail(options);
      message = Buffer.from(info.message as Uint8Array);
      return { ...info, accepted: [options.to] };
    }
  };
  const delivery = createSmtpMailDelivery('fallback@example.test', {
    transport
  });
  const request: TransactionalMailDeliveryRequest & {
    attachments: Array<{ path: string } | { href: string }>;
  } = {
    to: 'recipient@example.test',
    from: 'sender@example.test',
    subject: 'Réservation reçue ✓',
    text: 'Plain résumé ✓',
    html: '<p>HTML résumé ✓</p>',
    idempotencyKey: 'mime-roundtrip-123',
    messageId: '<mime-roundtrip-123@example.test>',
    attachments: [
      { path: '/this/path/must/not/be/opened' },
      { href: 'http://127.0.0.1:9/this-url-must-not-be-read' }
    ]
  };

  await expect(delivery.sendTransactional(request)).resolves.toMatchObject({
    acceptedAt: expect.any(Date)
  });

  expect(sentOptions).toMatchObject({
    disableFileAccess: true,
    disableUrlAccess: true,
    messageId: request.messageId,
    html: request.html,
    text: request.text
  });
  expect(sentOptions).not.toHaveProperty('attachments');
  expect(message).toBeInstanceOf(Buffer);

  const parsed = parseMultipartAlternative(message!.toString('utf8'));
  expect(parsed.headers.get('content-type')).toMatch(
    /^multipart\/alternative/iu
  );
  expect(decodeHeader(parsed.headers.get('subject') ?? '')).toBe(
    request.subject
  );
  expect(parsed.headers.get('message-id')).toBe(request.messageId);
  expect(
    parsed.parts.map((part) => part.headers.get('content-type')?.split(';')[0])
  ).toEqual(['text/plain', 'text/html']);
  expect(parsed.parts.map(decodePart)).toEqual([request.text, request.html]);
});
