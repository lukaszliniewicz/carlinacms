import { fail, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import type { MailDeliveryAdapter } from '@carlinacms/core/mail-delivery';
import type { ContactLocaleMessages } from '../messages';
import type { ContactSettings } from '../types';
import { SlidingWindowLimit } from '@carlinacms/sveltekit/server/sliding-window-limit';

export const contactFormSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(320),
  message: z.string().trim().min(10).max(10_000),
  website: z.string().max(500).optional().default(''),
  startedAt: z.coerce.number().int().positive()
});

export interface ContactActionDependencies {
  delivery: MailDeliveryAdapter;
  subjectPrefix: string;
  getSettings(locale: string): Promise<ContactSettings>;
  getMessages(locale: string): Promise<ContactLocaleMessages>;
  resolveLocale(code: string): Promise<string | undefined>;
  recipient?(settings: ContactSettings): string;
  now?(): number;
  rateLimit?: SlidingWindowLimit;
  minimumCompletionTimeMs?: number;
}

export function buildContactMailRequest({
  locale,
  name,
  email,
  message,
  settings,
  subjectPrefix,
  recipient
}: {
  locale: string;
  name: string;
  email: string;
  message: string;
  settings: ContactSettings;
  subjectPrefix: string;
  recipient?: (settings: ContactSettings) => string;
}) {
  return {
    to: recipient?.(settings) ?? settings.contactEmail,
    replyTo: email,
    subject: `${subjectPrefix} — ${name}`,
    text: `Name: ${name}\nEmail: ${email}\nLanguage: ${locale}\n\n${message}`
  };
}

export function createContactRouteAction(
  dependencies: ContactActionDependencies
) {
  const limiter =
    dependencies.rateLimit ?? new SlidingWindowLimit(15 * 60_000, 5);
  const now = dependencies.now ?? Date.now;
  const minimumCompletionTimeMs = dependencies.minimumCompletionTimeMs ?? 2500;

  return async ({
    request,
    getClientAddress,
    params
  }: Pick<RequestEvent, 'request' | 'getClientAddress' | 'params'>) => {
    const locale = await dependencies.resolveLocale(params.locale ?? '');
    if (!locale) {
      return fail(404, {
        success: false,
        message: 'Page not found.'
      });
    }
    const [messages, settings] = await Promise.all([
      dependencies.getMessages(locale),
      dependencies.getSettings(locale)
    ]);
    const raw = Object.fromEntries(await request.formData());
    const parsed = contactFormSchema.safeParse(raw);
    if (!parsed.success) {
      return fail(400, {
        success: false,
        message: messages.contactInvalid,
        fieldErrors: parsed.error.flatten().fieldErrors,
        values: {
          name: String(raw.name ?? ''),
          email: String(raw.email ?? ''),
          message: String(raw.message ?? '')
        }
      });
    }
    if (
      parsed.data.website ||
      now() - parsed.data.startedAt < minimumCompletionTimeMs
    ) {
      return {
        success: true,
        message: messages.contactSuccess
      };
    }
    const limit = limiter.record(getClientAddress());
    if (!limit.allowed) {
      return fail(429, {
        success: false,
        message: messages.contactRateLimited
      });
    }
    try {
      await dependencies.delivery.send(
        buildContactMailRequest({
          locale,
          name: parsed.data.name,
          email: parsed.data.email,
          message: parsed.data.message,
          settings,
          subjectPrefix: dependencies.subjectPrefix,
          recipient: dependencies.recipient
        })
      );
      return {
        success: true,
        message: messages.contactSuccess
      };
    } catch (cause) {
      console.error('Contact delivery failed.', cause);
      return fail(502, {
        success: false,
        message: messages.contactDeliveryFailed,
        values: parsed.data
      });
    }
  };
}
