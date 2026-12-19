import { describe, it } from 'vitest';
import type { Actions } from '@sveltejs/kit';
import {
  createBookingPaymentPage,
  createBookingPublicPage
} from '@carlinacms/module-booking/server/public-routes';
import type { BookingPublicMergedData } from '@carlinacms/module-booking/server/public-route-options';
import * as site from '../support/recipe-routes/site';

// The type step of `pnpm quality:static` (tsconfig.quality.json) checks this
// file; the assertions run once here too, but a regression is a compile error:
// a plain assertion fails to type-check and a negative one must keep its
// `@ts-expect-error`.
function expectType<T>(_value: T): void {}

const siteOptions = {
  composition: site.siteComposition as never,
  contribution: site.booking as never,
  database: site.getSiteDatabase,
  operationRegistry: site.getOperationRegistry as never
};

const legalDocuments = async (document: {
  readonly documentCode: string;
  readonly versionLabel: string;
  readonly locale: string;
}) => document;

const presentation = (locale: string, status: string) => ({ locale, status });

describe('booking route factory types', () => {
  it('carries decorate and siteCollectionView fields into the load data', () => {
    const _paymentPage = createBookingPublicPage({
      ...siteOptions,
      flow: 'payment',
      legalDocuments,
      decorate: () => ({ villaAvailability: 'projected' as const })
    });
    const _requestPage = createBookingPublicPage({
      ...siteOptions,
      flow: 'request',
      legalDocuments
    });
    const _decoratedPaymentPage = createBookingPaymentPage({
      ...siteOptions,
      presentation,
      decorate: () => ({ paymentMethods: ['bank'] as const })
    });
    const _siteViewPaymentPage = createBookingPaymentPage({
      ...siteOptions,
      presentation,
      siteCollectionView: async () => ({
        bankTransfer: { iban: 'GB00' } as const
      })
    });
    const _hostedPaymentPage = createBookingPaymentPage({
      ...siteOptions,
      presentation
    });

    // The hook's fields are part of the page data.
    expectType<'projected'>(
      null as unknown as Awaited<
        ReturnType<typeof _paymentPage.load>
      >['villaAvailability']
    );
    expectType<readonly ['bank']>(
      null as unknown as Awaited<
        ReturnType<typeof _decoratedPaymentPage>
      >['paymentMethods']
    );
    expectType<{ readonly iban: 'GB00' }>(
      null as unknown as Extract<
        Awaited<ReturnType<typeof _siteViewPaymentPage>>,
        { bankTransfer: unknown }
      >['bankTransfer']
    );
    // No hook, no field: the base data is unchanged.
    expectType<'offer' | 'review'>(
      null as unknown as Awaited<ReturnType<typeof _requestPage.load>>['stage']
    );
    type HostedData = Awaited<ReturnType<typeof _hostedPaymentPage>>;
    // @ts-expect-error - a payment page without siteCollectionView has no bankTransfer field
    expectType<unknown>(null as unknown as HostedData['bankTransfer']);
  });

  it('mounts exactly the flow’s action table, assignable to Actions', () => {
    const paymentPage = createBookingPublicPage({
      ...siteOptions,
      flow: 'payment',
      legalDocuments
    });
    const requestPage = createBookingPublicPage({
      ...siteOptions,
      flow: 'request',
      legalDocuments
    });

    const paymentActions: Actions = paymentPage.actions;
    const requestActions: Actions = requestPage.actions;
    expectType<Actions>(paymentActions);
    expectType<Actions>(requestActions);
    void paymentPage.actions['prepare-payment-details'];
    void requestPage.actions.submit;
    // @ts-expect-error - the payment flow has no submit action
    void paymentPage.actions.submit;
    // @ts-expect-error - the request flow has no prepare-payment-details action
    void requestPage.actions['prepare-payment-details'];
  });

  it('keeps the route type for a field a hook may leave out', () => {
    type Base = { locale: string; stage: 'offer' };
    type Optional = BookingPublicMergedData<Base, { locale?: number }>;
    expectType<Optional['locale']>('en');
    expectType<Optional['locale']>(1);
    type Required = BookingPublicMergedData<Base, { locale: number }>;
    expectType<Required['locale']>(1);
    // @ts-expect-error a field the hook always returns replaces the route's type
    expectType<Required['locale']>('en');
    type Added = BookingPublicMergedData<Base, { extra?: boolean }>;
    expectType<Added['extra']>(undefined);
    expectType<Added['stage']>('offer');
    type Either = BookingPublicMergedData<
      Base,
      { locale: number } | { other: true }
    >;
    expectType<Either>({ locale: 1, stage: 'offer' });
    expectType<Either>({ locale: 'en', stage: 'offer', other: true });
    // @ts-expect-error each member of a union of hook results merges on its own
    expectType<Either>({ locale: 'en', stage: 'offer' });
  });
});
