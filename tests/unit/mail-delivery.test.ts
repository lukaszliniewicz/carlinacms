import type { SendMailOptions } from 'nodemailer';
import { describe, expect, it, vi } from 'vitest';
import {
  assertValidTransactionalMailDeliveryRequest,
  TransactionalMailDeliveryError,
  type MailDeliveryAdapter,
  type TransactionalMailDeliveryRequest
} from '@carlinacms/core/mail-delivery';
import { createSmtpMailDelivery } from '@carlinacms/sveltekit/server/mail';

const request: TransactionalMailDeliveryRequest = {
  to: 'guest@example.test',
  from: 'bookings@example.test',
  replyTo: 'guest-reply@example.test',
  subject: 'Booking received',
  text: 'Your booking request has been received.',
  idempotencyKey: 'booking-confirmation-123',
  messageId: '<booking-confirmation-123@example.test>'
};

describe('mail delivery contract', () => {
  it('keeps simple adapters source-compatible', async () => {
    const legacy: MailDeliveryAdapter = {
      send: vi.fn(async () => 'legacy-result')
    };

    await expect(
      legacy.send({
        to: 'recipient@example.test',
        subject: 'Legacy message',
        text: 'Legacy body'
      })
    ).resolves.toBe('legacy-result');
    expect(legacy.sendTransactional).toBeUndefined();
  });

  it('passes the stable Message-ID and maps SMTP acceptance safely', async () => {
    const sent: SendMailOptions[] = [];
    const transport = {
      sendMail: vi.fn(async (options: SendMailOptions) => {
        sent.push(options);
        return {
          accepted: [options.to],
          response: '250 2.0.0 OK queued as smtp-42'
        };
      })
    };
    const delivery = createSmtpMailDelivery('fallback@example.test', {
      transport
    });

    const result = await delivery.sendTransactional(request);

    expect(sent).toEqual([
      {
        from: request.from,
        to: request.to,
        subject: request.subject,
        text: request.text,
        replyTo: request.replyTo,
        messageId: request.messageId,
        disableFileAccess: true,
        disableUrlAccess: true
      }
    ]);
    expect(result.acceptedAt).toBeInstanceOf(Date);
    expect(result.providerMessageReference).toBe(
      '250 2.0.0 OK queued as smtp-42'
    );
  });

  it.each([
    { responseCode: 451, outcome: 'retryable' as const },
    { responseCode: 550, outcome: 'permanent' as const }
  ])(
    'classifies explicit SMTP $responseCode rejections without exposing provider data',
    async ({ responseCode, outcome }) => {
      const providerError = Object.assign(
        new Error('smtp_password=private-provider-secret'),
        {
          code: 'EENVELOPE',
          command: 'RCPT TO',
          response: `${responseCode} 5.1.1 private-provider-secret`,
          responseCode
        }
      );
      const transport = {
        sendMail: vi.fn(async () => {
          throw providerError;
        })
      };
      const delivery = createSmtpMailDelivery('fallback@example.test', {
        transport
      });

      let thrown: unknown;
      try {
        await delivery.sendTransactional(request);
      } catch (error) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(TransactionalMailDeliveryError);
      expect(thrown).toMatchObject({
        outcome,
        message: 'Transactional mail delivery failed.'
      });
      expect(thrown).not.toHaveProperty('cause');
      expect(String(thrown)).not.toContain('private-provider-secret');
      expect(String(thrown)).not.toContain('smtp_password');
    }
  );

  it.each([
    {
      label: 'connection timeout',
      error: Object.assign(new Error('private connection details'), {
        code: 'ETIMEDOUT',
        command: 'CONN'
      })
    },
    {
      label: 'DATA timeout',
      error: Object.assign(new Error('private DATA details'), {
        code: 'ETIMEDOUT',
        command: 'DATA'
      })
    },
    {
      label: 'unverified numeric response code',
      error: Object.assign(new Error('private provider details'), {
        responseCode: 451
      })
    },
    { label: 'unknown failure', error: new Error('private provider details') }
  ])('treats $label as uncertain', async ({ error }) => {
    const transport = {
      sendMail: vi.fn(async () => {
        throw error;
      })
    };
    const delivery = createSmtpMailDelivery('fallback@example.test', {
      transport
    });

    await expect(delivery.sendTransactional(request)).rejects.toMatchObject({
      name: 'TransactionalMailDeliveryError',
      outcome: 'uncertain',
      message: 'Transactional mail delivery failed.'
    });
  });

  it('does not start a send once the worker has signalled shutdown', async () => {
    const transport = { sendMail: vi.fn(async () => ({ accepted: ['x'] })) };
    const delivery = createSmtpMailDelivery('fallback@example.test', {
      transport
    });
    const shutdown = new AbortController();
    shutdown.abort();

    await expect(
      delivery.sendTransactional(request, { signal: shutdown.signal })
    ).rejects.toMatchObject({ outcome: 'retryable' });
    expect(transport.sendMail).not.toHaveBeenCalled();
  });

  it('retains the legacy SMTP send result and does not add transactional headers', async () => {
    const transport = {
      sendMail: vi.fn(async () => ({ accepted: ['recipient@example.test'] }))
    };
    const delivery = createSmtpMailDelivery('fallback@example.test', {
      transport
    });

    await expect(
      delivery.send({
        to: 'recipient@example.test',
        subject: 'Legacy message',
        text: 'Legacy body'
      })
    ).resolves.toEqual({ accepted: ['recipient@example.test'] });
    expect(transport.sendMail).toHaveBeenCalledWith({
      from: 'fallback@example.test',
      to: 'recipient@example.test',
      subject: 'Legacy message',
      text: 'Legacy body',
      replyTo: undefined,
      disableFileAccess: true,
      disableUrlAccess: true
    });
  });

  it('rejects malformed transactional identity without echoing values', () => {
    const invalid = {
      ...request,
      idempotencyKey: 'secret-key\nwith-content'
    };

    expect(() => assertValidTransactionalMailDeliveryRequest(invalid)).toThrow(
      'idempotencyKey'
    );
    try {
      assertValidTransactionalMailDeliveryRequest(invalid);
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).not.toContain('secret-key');
      expect((error as Error).message).not.toContain('with-content');
    }
  });

  it('enforces UTF-8 byte bounds and safe plain-text controls', () => {
    expect(() =>
      assertValidTransactionalMailDeliveryRequest({
        ...request,
        subject: 'ą'.repeat(500)
      })
    ).toThrow('subject');
    expect(() =>
      assertValidTransactionalMailDeliveryRequest({
        ...request,
        text: 'unsafe\u0000body'
      })
    ).toThrow('text');
    expect(() =>
      assertValidTransactionalMailDeliveryRequest({
        ...request,
        text: 'A permitted line.\r\nAnother permitted line.\tIndented.'
      })
    ).not.toThrow();
  });

  it('validates optional HTML as bounded Unicode text without controls', () => {
    expect(() =>
      assertValidTransactionalMailDeliveryRequest({
        ...request,
        html: '<p>OK</p>'
      })
    ).not.toThrow();
    expect(() =>
      assertValidTransactionalMailDeliveryRequest({
        ...request,
        html: 'é'.repeat(50_000)
      })
    ).not.toThrow();

    for (const html of [
      '',
      42,
      '<p>unsafe\u0000html</p>',
      '<p>\ud800</p>',
      'é'.repeat(50_001),
      undefined
    ]) {
      let thrown: unknown;
      try {
        assertValidTransactionalMailDeliveryRequest({ ...request, html });
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(TypeError);
      expect((thrown as Error).message).toBe(
        'Transactional mail request has an invalid html.'
      );
    }
  });

  it('rejects malformed HTML before invoking the provider and forwards explicit HTML', async () => {
    const transport = {
      sendMail: vi.fn(async (options: SendMailOptions) => ({
        accepted: [options.to],
        response: '250 2.0.0 OK'
      }))
    };
    const delivery = createSmtpMailDelivery('fallback@example.test', {
      transport
    });

    for (const html of [
      '',
      42,
      '<p>bad\u0001html</p>',
      '<p>\ud800</p>',
      'é'.repeat(50_001),
      undefined
    ]) {
      await expect(
        delivery.sendTransactional({
          ...request,
          html
        } as TransactionalMailDeliveryRequest)
      ).rejects.toThrow('html');
    }
    expect(transport.sendMail).not.toHaveBeenCalled();

    const inheritedHtml = Object.assign(
      Object.create({ html: { path: '/private' } }),
      request
    );
    await expect(delivery.sendTransactional(inheritedHtml)).rejects.toThrow(
      'html'
    );
    expect(transport.sendMail).not.toHaveBeenCalled();

    await delivery.sendTransactional({ ...request, html: '<p>Good</p>' });
    expect(transport.sendMail).toHaveBeenCalledWith({
      from: request.from,
      to: request.to,
      subject: request.subject,
      text: request.text,
      html: '<p>Good</p>',
      replyTo: request.replyTo,
      messageId: request.messageId,
      disableFileAccess: true,
      disableUrlAccess: true
    });
  });

  it('treats empty acceptance metadata as uncertain', async () => {
    const transport = {
      sendMail: vi.fn(async () => ({
        accepted: [],
        response: '550 rejected with private provider details'
      }))
    };
    const delivery = createSmtpMailDelivery('fallback@example.test', {
      transport
    });

    await expect(delivery.sendTransactional(request)).rejects.toMatchObject({
      name: 'TransactionalMailDeliveryError',
      outcome: 'uncertain',
      message: 'Transactional mail delivery failed.'
    });
  });
});
