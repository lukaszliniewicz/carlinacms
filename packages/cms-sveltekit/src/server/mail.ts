import nodemailer from 'nodemailer';
import type { SendMailOptions } from 'nodemailer';
import {
  assertValidTransactionalMailDeliveryRequest,
  boundedProviderMessageReference,
  TransactionalMailDeliveryError
} from '@carlinacms/core/mail-delivery';
import type {
  MailDeliveryRequest,
  MailDeliveryResult,
  TransactionalMailDeliveryAdapter,
  TransactionalMailDeliveryOptions,
  TransactionalMailDeliveryRequest
} from '@carlinacms/core/mail-delivery';

interface SmtpMailSendInfo {
  accepted?: unknown;
  response?: unknown;
}

interface NodemailerSmtpError extends Error {
  code?: unknown;
  command?: unknown;
  response?: unknown;
  responseCode?: unknown;
}

const smtpResponseErrorCodes = ['EAUTH', 'EENVELOPE', 'EMESSAGE', 'EPROTOCOL'];

function smtpRejectionOutcome(
  error: unknown
): 'retryable' | 'permanent' | 'uncertain' {
  try {
    if (!(error instanceof Error)) return 'uncertain';
    const smtpError = error as NodemailerSmtpError;
    if (
      typeof smtpError.code !== 'string' ||
      !smtpResponseErrorCodes.includes(smtpError.code) ||
      typeof smtpError.command !== 'string' ||
      smtpError.command === 'CONN' ||
      smtpError.command === 'API' ||
      typeof smtpError.response !== 'string' ||
      typeof smtpError.responseCode !== 'number' ||
      !Number.isInteger(smtpError.responseCode) ||
      smtpError.responseCode < 400 ||
      smtpError.responseCode > 599
    )
      return 'uncertain';

    const responseCode = /^(\d{3})[ -]/u.exec(smtpError.response)?.[1];
    if (
      responseCode === undefined ||
      Number(responseCode) !== smtpError.responseCode
    ) {
      return 'uncertain';
    }
    return smtpError.responseCode < 500 ? 'retryable' : 'permanent';
  } catch {
    return 'uncertain';
  }
}

export interface SmtpMailDeliveryTransport {
  sendMail(options: SendMailOptions): Promise<unknown>;
}

export interface SmtpMailDeliveryOptions {
  transport?: SmtpMailDeliveryTransport;
}

const transport: SmtpMailDeliveryTransport = nodemailer.createTransport({
  host: process.env.SMTP_HOST ?? '127.0.0.1',
  port: Number(process.env.SMTP_PORT ?? 25),
  secure: process.env.SMTP_SECURE === 'true',
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 30_000,
  tls: {
    rejectUnauthorized: process.env.SMTP_TLS_REJECT_UNAUTHORIZED !== 'false'
  },
  ...(process.env.SMTP_USER && process.env.SMTP_PASSWORD
    ? {
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASSWORD
        }
      }
    : {})
});

export function createSmtpMailDelivery(
  defaultFrom: string,
  options: SmtpMailDeliveryOptions = {}
): TransactionalMailDeliveryAdapter {
  const mailTransport = options.transport ?? transport;

  return Object.freeze({
    send(options: MailDeliveryRequest) {
      return mailTransport.sendMail({
        from: process.env.CONTACT_FROM ?? defaultFrom,
        to: options.to,
        subject: options.subject,
        text: options.text,
        replyTo: options.replyTo,
        disableFileAccess: true,
        disableUrlAccess: true
      });
    },
    async sendTransactional(
      options: TransactionalMailDeliveryRequest,
      delivery?: TransactionalMailDeliveryOptions
    ): Promise<MailDeliveryResult> {
      assertValidTransactionalMailDeliveryRequest(options);
      // An SMTP command in flight cannot be taken back, so shutdown can only
      // stop a send that has not begun; nothing was sent, a resend is safe.
      if (delivery?.signal?.aborted)
        throw new TransactionalMailDeliveryError('retryable');
      const from = options.from ?? process.env.CONTACT_FROM ?? defaultFrom;
      const request = { ...options, from };
      assertValidTransactionalMailDeliveryRequest(request);

      let info: unknown;
      try {
        info = await mailTransport.sendMail({
          from,
          to: options.to,
          subject: options.subject,
          text: options.text,
          ...(options.html === undefined ? {} : { html: options.html }),
          replyTo: options.replyTo,
          messageId: options.messageId,
          disableFileAccess: true,
          disableUrlAccess: true
        });
      } catch (error) {
        throw new TransactionalMailDeliveryError(smtpRejectionOutcome(error));
      }

      const accepted = (info as SmtpMailSendInfo | null)?.accepted;
      if (!Array.isArray(accepted) || accepted.length === 0) {
        throw new TransactionalMailDeliveryError('uncertain');
      }

      const providerMessageReference = boundedProviderMessageReference(
        (info as SmtpMailSendInfo | null)?.response
      );
      return {
        acceptedAt: new Date(),
        ...(providerMessageReference === undefined
          ? {}
          : { providerMessageReference })
      };
    }
  });
}
