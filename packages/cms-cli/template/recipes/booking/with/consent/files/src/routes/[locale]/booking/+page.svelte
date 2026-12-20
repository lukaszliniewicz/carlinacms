<script lang="ts">
  import AltchaWidget from '@carlinacms/integration-altcha/components/AltchaWidget.svelte';
  import BookingAvailabilityPicker from '@carlinacms/module-booking/components/BookingAvailabilityPicker.svelte';
  import BookingOfferCountdown from '@carlinacms/module-booking/components/BookingOfferCountdown.svelte';
  import BookingQuantityControl from '@carlinacms/module-booking/components/BookingQuantityControl.svelte';

  const { data, form } = $props();

  const message = (key: string) => data.messages?.[key] ?? key;
  const formValue = (field: string, fallback = '') =>
    form?.values?.[field] ?? fallback;
  const fieldError = (field: string) => form?.fieldErrors?.[field];
  const errorId = (field: string) => `${field}-error`;
  const errorTarget = (field: string) =>
    field.startsWith('legal.terms.') ? 'booking-terms' : field;
  const errorMessageKey = (code: string | undefined) => {
    switch (code) {
      case 'required':
        return data.messageKeys.errorRequired;
      case 'out-of-range':
        return data.messageKeys.errorOutOfRange;
      case 'unknown-field':
        return data.messageKeys.errorUnknownField;
      case 'duplicate':
        return data.messageKeys.errorDuplicate;
      case 'mismatch':
        return data.messageKeys.errorMismatch;
      case 'control-character':
        return data.messageKeys.errorControlCharacter;
      default:
        return data.messageKeys.errorInvalid;
    }
  };
  const formErrorMessageKey = () =>
    form?.formError === 'temporary'
      ? data.messageKeys.temporaryUnavailable
      : data.messageKeys.errorRequestRejected;
  const amount = (minor: number, currency: string) =>
    new Intl.NumberFormat(data.locale, {
      style: 'currency',
      currency,
      currencyDisplay: 'code'
    }).format(minor / 100);
  const nightlyAmount = (minor: number, currency: string) =>
    new Intl.NumberFormat(data.locale, {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
      maximumFractionDigits: 2
    }).format(minor / 100);
  const exactTime = (value: string) =>
    new Intl.DateTimeFormat(data.locale, {
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(new Date(value));
  const template = (key: string, values: Record<string, string | number>) =>
    Object.entries(values).reduce(
      (result, [name, value]) => result.replaceAll(`{${name}}`, String(value)),
      message(key)
    );
  const formatNights = (count: number) => {
    const category = new Intl.PluralRules(data.locale).select(count);
    const key =
      category === 'one'
        ? data.messageKeys.nightsOne
        : category === 'few'
          ? data.messageKeys.nightsFew
          : category === 'many'
            ? data.messageKeys.nightsMany
            : data.messageKeys.nightsOther;
    return template(key, { count });
  };
  const formatRemaining = (count: number) =>
    template(data.messageKeys.reviewMinutesRemaining, { count });
  const pickerMessages = $derived({
    calendarMode: message(data.messageKeys.calendarMode),
    compactMode: message(data.messageKeys.compactMode),
    arrival: message(data.messageKeys.arrival),
    departure: message(data.messageKeys.departure),
    previousMonth: message(data.messageKeys.previousMonth),
    nextMonth: message(data.messageKeys.nextMonth),
    chooseArrival: message(data.messageKeys.chooseArrival),
    chooseDeparture: message(data.messageKeys.chooseDeparture),
    clearDates: message(data.messageKeys.clearDates),
    available: message(data.messageKeys.available),
    unavailable: message(data.messageKeys.unavailable),
    past: message(data.messageKeys.past),
    selectedArrival: message(data.messageKeys.selectedArrival),
    selectedDeparture: message(data.messageKeys.selectedDeparture),
    availabilityUpdated: message(data.messageKeys.availabilityUpdated),
    manualHint: message(data.messageKeys.manualHint),
    nightlyRate: message(data.messageKeys.nightlyRate)
  });
  const offerFields = $derived(
    data.stage === 'offer' ? data.fields : data.offerFields
  );
  const offerValue = (field: string, fallback = '') => {
    const preserved = formValue(field);
    if (preserved !== '') return preserved;
    if (data.stage !== 'review') return fallback;
    if (field === data.offerFields.arrival) return data.review.stay.arrival;
    if (field === data.offerFields.departure) return data.review.stay.departure;
    if (field === data.offerFields.adults)
      return String(data.review.stay.adults);
    if (field === data.offerFields.children)
      return String(data.review.stay.children);
    if (field === data.offerFields.pets) return String(data.review.stay.pets);
    return fallback;
  };
  const quantityLabel = (direction: 'decrease' | 'increase', noun: string) =>
    `${message(data.messageKeys[direction])} ${noun.toLocaleLowerCase(data.locale)}`;
  const abuseFallbackLabel = $derived(
    data.locale === 'pl'
      ? 'Skorzystaj z formularza alternatywnego'
      : 'Use the alternative form'
  );
  const abuseUnavailableMessage = $derived(
    data.locale === 'pl'
      ? 'Nie udało się uruchomić zabezpieczenia formularza.'
      : 'The form security check could not be loaded.'
  );
</script>

<svelte:head>
  <title>{message(data.messageKeys.title)}</title>
  <meta name="description" content={message(data.messageKeys.description)} />
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<main id="main-content" class="booking-page">
  {#if data.submitted}<p class="booking-status" role="status">
      {message(data.messageKeys.submitted)}
    </p>{/if}
  <header class="booking-header">
    <p class="booking-kicker">{data.stage === 'offer' ? '01' : '02'}</p>
    <h1>
      {message(
        data.stage === 'offer'
          ? data.messageKeys.offerTitle
          : data.messageKeys.reviewTitle
      )}
    </h1>
    <p>
      {message(
        data.stage === 'offer'
          ? data.messageKeys.offerDescription
          : data.messageKeys.reviewDescription
      )}
    </p>
  </header>

  {#if form?.success === false}
    <section
      class="booking-error-summary"
      role="alert"
      aria-labelledby="booking-error-title"
      tabindex="-1"
    >
      <h2 id="booking-error-title">{message(data.messageKeys.errorSummary)}</h2>
      {#if form.formError}<p>{message(formErrorMessageKey())}</p>{/if}
      {#if form.fieldErrors}<ul>
          {#each Object.entries(form.fieldErrors) as [field, code] (field)}<li>
              <a href={`#${errorTarget(field)}`}>
                {message(errorMessageKey(code))}
              </a>
            </li>{/each}
        </ul>{/if}
    </section>
  {/if}

  {#if data.stage === 'offer'}
    <form method="POST" action={data.action} class="booking-form">
      <input type="hidden" name={offerFields.locale} value={data.locale} />
      <input
        type="hidden"
        name={data.transportFields.csrf}
        value={data.csrfToken}
      />
      <input
        type="hidden"
        name={data.transportFields.idempotencyKey}
        value={form?.retryIdempotencyKey ?? data.idempotencyKey}
      />
      <div class="booking-form-trap" aria-hidden="true" inert>
        <label for="booking-contact-company">Company</label><input
          id="booking-contact-company"
          name={data.transportFields.honeypot}
          type="text"
          tabindex="-1"
          autocomplete="off"
          value=""
        />
      </div>
      <fieldset>
        <legend>{message(data.messageKeys.stayLegend)}</legend>
        <BookingAvailabilityPicker
          availability={data.availability}
          locale={data.locale}
          today={data.today}
          arrivalName={offerFields.arrival}
          departureName={offerFields.departure}
          arrivalValue={offerValue(offerFields.arrival)}
          departureValue={offerValue(offerFields.departure)}
          minimumStayNights={1}
          messages={pickerMessages}
          {formatNights}
          formatNightlyRate={nightlyAmount}
          arrivalErrorId={fieldError(offerFields.arrival)
            ? errorId(offerFields.arrival)
            : undefined}
          departureErrorId={fieldError(offerFields.departure)
            ? errorId(offerFields.departure)
            : undefined}
        />
        {#if fieldError(offerFields.arrival)}<p
            id={errorId(offerFields.arrival)}
            class="field-error"
          >
            {message(errorMessageKey(fieldError(offerFields.arrival)))}
          </p>{/if}
        {#if fieldError(offerFields.departure)}<p
            id={errorId(offerFields.departure)}
            class="field-error"
          >
            {message(errorMessageKey(fieldError(offerFields.departure)))}
          </p>{/if}
      </fieldset>
      <fieldset>
        <legend>{message(data.messageKeys.guestsLegend)}</legend>
        <div class="booking-grid booking-grid-three">
          <div>
            <BookingQuantityControl
              name={offerFields.adults}
              label={message(data.messageKeys.adults)}
              value={Number(offerValue(offerFields.adults, '1'))}
              minimum={1}
              maximum={data.bounds.adults}
              decrementLabel={quantityLabel(
                'decrease',
                message(data.messageKeys.adults)
              )}
              incrementLabel={quantityLabel(
                'increase',
                message(data.messageKeys.adults)
              )}
              errorId={fieldError(offerFields.adults)
                ? errorId(offerFields.adults)
                : undefined}
            />{#if fieldError(offerFields.adults)}<p
                id={errorId(offerFields.adults)}
                class="field-error"
              >
                {message(errorMessageKey(fieldError(offerFields.adults)))}
              </p>{/if}
          </div>
          <div>
            <BookingQuantityControl
              name={offerFields.children}
              label={message(data.messageKeys.children)}
              value={Number(offerValue(offerFields.children, '0'))}
              maximum={data.bounds.children}
              decrementLabel={quantityLabel(
                'decrease',
                message(data.messageKeys.children)
              )}
              incrementLabel={quantityLabel(
                'increase',
                message(data.messageKeys.children)
              )}
              errorId={fieldError(offerFields.children)
                ? errorId(offerFields.children)
                : undefined}
            />{#if fieldError(offerFields.children)}<p
                id={errorId(offerFields.children)}
                class="field-error"
              >
                {message(errorMessageKey(fieldError(offerFields.children)))}
              </p>{/if}
          </div>
          <div>
            <BookingQuantityControl
              name={offerFields.pets}
              label={message(data.messageKeys.pets)}
              value={Number(offerValue(offerFields.pets, '0'))}
              maximum={data.bounds.pets}
              decrementLabel={quantityLabel(
                'decrease',
                message(data.messageKeys.pets)
              )}
              incrementLabel={quantityLabel(
                'increase',
                message(data.messageKeys.pets)
              )}
              errorId={fieldError(offerFields.pets)
                ? errorId(offerFields.pets)
                : undefined}
            />{#if fieldError(offerFields.pets)}<p
                id={errorId(offerFields.pets)}
                class="field-error"
              >
                {message(errorMessageKey(fieldError(offerFields.pets)))}
              </p>{/if}
          </div>
        </div>
      </fieldset>
      <AltchaWidget
        challengeUrl={data.abuseChallengeUrl}
        responseField={data.transportFields.abuseProof}
        fallbackHref={data.abuseFallbackHref}
        fallbackLabel={abuseFallbackLabel}
        language={data.locale}
        unavailableMessage={abuseUnavailableMessage}
      />
      <button class="booking-submit" type="submit">
        {message(data.messageKeys.offerContinue)}
        <span aria-hidden="true">→</span>
      </button>
    </form>
  {:else}
    <section class="booking-review" aria-labelledby="booking-review-title">
      <div class="booking-review-heading">
        <div>
          <p class="booking-kicker">{message(data.messageKeys.reviewStay)}</p>
          <h2 id="booking-review-title">
            {data.review.stay.arrival} <span>→</span>
            {data.review.stay.departure}
          </h2>
        </div>
        <BookingOfferCountdown
          expiresAt={data.review.expiresAt}
          serverNow={data.serverNow}
          remainingLabel={message(data.messageKeys.reviewExpiresIn)}
          expiredLabel={message(data.messageKeys.reviewExpired)}
          {formatRemaining}
        />
      </div>
      <dl class="booking-review-grid">
        <div>
          <dt>{message(data.messageKeys.reviewGuests)}</dt>
          <dd>{data.review.stay.adults} / {data.review.stay.children}</dd>
        </div>
        <div>
          <dt>{message(data.messageKeys.reviewPets)}</dt>
          <dd>{data.review.stay.pets}</dd>
        </div>
        <div>
          <dt>{message(data.messageKeys.reviewAccommodation)}</dt>
          <dd>
            {amount(
              data.review.quote.accommodationTotalMinor,
              data.review.quote.currency
            )}
          </dd>
        </div>
        <div>
          <dt>{message(data.messageKeys.reviewMandatoryFees)}</dt>
          <dd>
            {amount(
              data.review.quote.mandatoryFeesTotalMinor,
              data.review.quote.currency
            )}
          </dd>
        </div>
        <div>
          <dt>{message(data.messageKeys.reviewDiscount)}</dt>
          <dd>
            {amount(
              data.review.quote.discountTotalMinor,
              data.review.quote.currency
            )}
          </dd>
        </div>
        <div class="booking-review-total">
          <dt>{message(data.messageKeys.reviewGrandTotal)}</dt>
          <dd>
            {amount(
              data.review.quote.grandTotalMinor,
              data.review.quote.currency
            )}
          </dd>
        </div>
      </dl>
      {#if data.review.securityDeposit}
        <div class="booking-security-deposit">
          <h3>{message(data.messageKeys.reviewSecurityDeposit)}</h3>
          {#if data.review.securityDeposit.mode === 'none'}<p>
              {message(data.messageKeys.reviewSecurityDepositNone)}
            </p>{:else}
            <p>
              <strong>
                {amount(
                  data.review.securityDeposit.amountMinor,
                  data.review.quote.currency
                )}
              </strong>
            </p>
            <p>
              {template(data.messageKeys.reviewSecurityDepositTerms, {
                days: data.review.securityDeposit.returnWithinDays
              })}
            </p>
          {/if}
        </div>
      {/if}
      <p class="booking-review-expiry">
        {message(data.messageKeys.reviewExpiresAt)}
        <time datetime={data.review.expiresAt}>
          {exactTime(data.review.expiresAt)}
        </time>
      </p>
    </section>

    <details class="booking-change-stay">
      <summary>
        {message(data.messageKeys.reviewReplace)}
        <span aria-hidden="true">＋</span>
      </summary>
      <form
        method="POST"
        action={data.offerAction}
        class="booking-reprice-form"
      >
        <input
          type="hidden"
          name={offerFields.locale}
          value={data.locale}
        /><input
          type="hidden"
          name={data.transportFields.csrf}
          value={data.csrfToken}
        /><input
          type="hidden"
          name={data.transportFields.idempotencyKey}
          value={form?.retryIdempotencyKey ?? data.offerIdempotencyKey}
        />
        <div class="booking-form-trap" aria-hidden="true" inert>
          <label for="booking-reprice-company">Company</label><input
            id="booking-reprice-company"
            name={data.transportFields.honeypot}
            type="text"
            tabindex="-1"
            autocomplete="off"
            value=""
          />
        </div>
        <BookingAvailabilityPicker
          availability={data.availability}
          locale={data.locale}
          today={data.today}
          arrivalName={offerFields.arrival}
          departureName={offerFields.departure}
          arrivalValue={offerValue(offerFields.arrival)}
          departureValue={offerValue(offerFields.departure)}
          minimumStayNights={1}
          messages={pickerMessages}
          {formatNights}
          formatNightlyRate={nightlyAmount}
        />
        <div class="booking-grid booking-grid-three booking-reprice-quantities">
          <BookingQuantityControl
            name={offerFields.adults}
            label={message(data.messageKeys.adults)}
            value={Number(offerValue(offerFields.adults, '1'))}
            minimum={1}
            maximum={data.bounds.adults}
            decrementLabel={quantityLabel(
              'decrease',
              message(data.messageKeys.adults)
            )}
            incrementLabel={quantityLabel(
              'increase',
              message(data.messageKeys.adults)
            )}
          />
          <BookingQuantityControl
            name={offerFields.children}
            label={message(data.messageKeys.children)}
            value={Number(offerValue(offerFields.children, '0'))}
            maximum={data.bounds.children}
            decrementLabel={quantityLabel(
              'decrease',
              message(data.messageKeys.children)
            )}
            incrementLabel={quantityLabel(
              'increase',
              message(data.messageKeys.children)
            )}
          />
          <BookingQuantityControl
            name={offerFields.pets}
            label={message(data.messageKeys.pets)}
            value={Number(offerValue(offerFields.pets, '0'))}
            maximum={data.bounds.pets}
            decrementLabel={quantityLabel(
              'decrease',
              message(data.messageKeys.pets)
            )}
            incrementLabel={quantityLabel(
              'increase',
              message(data.messageKeys.pets)
            )}
          />
        </div>
        <AltchaWidget
          challengeUrl={data.offerAbuseChallengeUrl}
          responseField={data.transportFields.abuseProof}
          fallbackHref={data.abuseFallbackHref}
          fallbackLabel={abuseFallbackLabel}
          language={data.locale}
          unavailableMessage={abuseUnavailableMessage}
        />
        <button class="booking-submit secondary" type="submit">
          {message(data.messageKeys.reviewReplace)}
          <span aria-hidden="true">↻</span>
        </button>
      </form>
    </details>

    <form
      method="POST"
      action={data.action}
      class="booking-form booking-details-form"
    >
      <input
        type="hidden"
        name={data.fields.locale}
        value={data.locale}
      /><input
        type="hidden"
        name={data.transportFields.csrf}
        value={data.csrfToken}
      /><input
        type="hidden"
        name={data.transportFields.idempotencyKey}
        value={form?.retryIdempotencyKey ?? data.idempotencyKey}
      />
      <div class="booking-form-trap" aria-hidden="true" inert>
        <label for="booking-details-company">Company</label><input
          id="booking-details-company"
          name={data.transportFields.honeypot}
          type="text"
          tabindex="-1"
          autocomplete="off"
          value=""
        />
      </div>
      <fieldset>
        <legend>{message(data.messageKeys.reviewDetails)}</legend>
        <p>{message(data.messageKeys.reviewManualAddress)}</p>
        <div class="booking-grid booking-grid-two">
          <div class="booking-field">
            <label for={data.fields.givenName}>
              {message(data.messageKeys.givenName)}
            </label><input
              id={data.fields.givenName}
              name={data.fields.givenName}
              type="text"
              autocomplete="given-name"
              maxlength={data.bounds.nameCharacters}
              required
              value={formValue(data.fields.givenName)}
              aria-invalid={fieldError(data.fields.givenName)
                ? 'true'
                : undefined}
              aria-describedby={fieldError(data.fields.givenName)
                ? errorId(data.fields.givenName)
                : undefined}
            />{#if fieldError(data.fields.givenName)}<p
                id={errorId(data.fields.givenName)}
                class="field-error"
              >
                {message(errorMessageKey(fieldError(data.fields.givenName)))}
              </p>{/if}
          </div>
          <div class="booking-field">
            <label for={data.fields.familyName}>
              {message(data.messageKeys.familyName)}
            </label><input
              id={data.fields.familyName}
              name={data.fields.familyName}
              type="text"
              autocomplete="family-name"
              maxlength={data.bounds.nameCharacters}
              required
              value={formValue(data.fields.familyName)}
              aria-invalid={fieldError(data.fields.familyName)
                ? 'true'
                : undefined}
              aria-describedby={fieldError(data.fields.familyName)
                ? errorId(data.fields.familyName)
                : undefined}
            />{#if fieldError(data.fields.familyName)}<p
                id={errorId(data.fields.familyName)}
                class="field-error"
              >
                {message(errorMessageKey(fieldError(data.fields.familyName)))}
              </p>{/if}
          </div>
          <div class="booking-field">
            <label for={data.fields.email}>
              {message(data.messageKeys.email)}
            </label><input
              id={data.fields.email}
              name={data.fields.email}
              type="email"
              autocomplete="email"
              maxlength={data.bounds.emailCharacters}
              required
              value={formValue(data.fields.email)}
              aria-invalid={fieldError(data.fields.email) ? 'true' : undefined}
              aria-describedby={fieldError(data.fields.email)
                ? errorId(data.fields.email)
                : undefined}
            />{#if fieldError(data.fields.email)}<p
                id={errorId(data.fields.email)}
                class="field-error"
              >
                {message(errorMessageKey(fieldError(data.fields.email)))}
              </p>{/if}
          </div>
          <div class="booking-field">
            <label for={data.fields.phone}>
              {message(data.messageKeys.phone)}
            </label><input
              id={data.fields.phone}
              name={data.fields.phone}
              type="tel"
              inputmode="tel"
              autocomplete="tel"
              maxlength={data.bounds.phoneCharacters}
              pattern={'\\+[1-9][0-9]{1,14}'}
              required
              value={formValue(data.fields.phone)}
              aria-invalid={fieldError(data.fields.phone) ? 'true' : undefined}
              aria-describedby={fieldError(data.fields.phone)
                ? errorId(data.fields.phone)
                : undefined}
            />{#if fieldError(data.fields.phone)}<p
                id={errorId(data.fields.phone)}
                class="field-error"
              >
                {message(errorMessageKey(fieldError(data.fields.phone)))}
              </p>{/if}
          </div>
          <div class="booking-field booking-field-wide">
            <label for={data.fields.streetAddress}>
              {message(data.messageKeys.streetAddress)}
            </label><input
              id={data.fields.streetAddress}
              name={data.fields.streetAddress}
              type="text"
              autocomplete="street-address"
              maxlength={data.bounds.streetAddressCharacters}
              required
              value={formValue(data.fields.streetAddress)}
              aria-invalid={fieldError(data.fields.streetAddress)
                ? 'true'
                : undefined}
              aria-describedby={fieldError(data.fields.streetAddress)
                ? errorId(data.fields.streetAddress)
                : undefined}
            />{#if fieldError(data.fields.streetAddress)}<p
                id={errorId(data.fields.streetAddress)}
                class="field-error"
              >
                {message(
                  errorMessageKey(fieldError(data.fields.streetAddress))
                )}
              </p>{/if}
          </div>
          <div class="booking-field">
            <label for={data.fields.postalCode}>
              {message(data.messageKeys.postalCode)}
            </label><input
              id={data.fields.postalCode}
              name={data.fields.postalCode}
              type="text"
              autocomplete="postal-code"
              maxlength={data.bounds.postalCodeCharacters}
              required
              value={formValue(data.fields.postalCode)}
              aria-invalid={fieldError(data.fields.postalCode)
                ? 'true'
                : undefined}
              aria-describedby={fieldError(data.fields.postalCode)
                ? errorId(data.fields.postalCode)
                : undefined}
            />{#if fieldError(data.fields.postalCode)}<p
                id={errorId(data.fields.postalCode)}
                class="field-error"
              >
                {message(errorMessageKey(fieldError(data.fields.postalCode)))}
              </p>{/if}
          </div>
          <div class="booking-field">
            <label for={data.fields.locality}>
              {message(data.messageKeys.locality)}
            </label><input
              id={data.fields.locality}
              name={data.fields.locality}
              type="text"
              autocomplete="address-level2"
              maxlength={data.bounds.localityCharacters}
              required
              value={formValue(data.fields.locality)}
              aria-invalid={fieldError(data.fields.locality)
                ? 'true'
                : undefined}
              aria-describedby={fieldError(data.fields.locality)
                ? errorId(data.fields.locality)
                : undefined}
            />{#if fieldError(data.fields.locality)}<p
                id={errorId(data.fields.locality)}
                class="field-error"
              >
                {message(errorMessageKey(fieldError(data.fields.locality)))}
              </p>{/if}
          </div>
          <div class="booking-field">
            <label for={data.fields.region}>
              {message(data.messageKeys.region)}
              <span>({message(data.messageKeys.optional)})</span>
            </label><input
              id={data.fields.region}
              name={data.fields.region}
              type="text"
              autocomplete="address-level1"
              maxlength={data.bounds.regionCharacters}
              value={formValue(data.fields.region)}
              aria-invalid={fieldError(data.fields.region) ? 'true' : undefined}
              aria-describedby={fieldError(data.fields.region)
                ? errorId(data.fields.region)
                : undefined}
            />{#if fieldError(data.fields.region)}<p
                id={errorId(data.fields.region)}
                class="field-error"
              >
                {message(errorMessageKey(fieldError(data.fields.region)))}
              </p>{/if}
          </div>
          <div class="booking-field">
            <label for={data.fields.countryCode}>
              {message(data.messageKeys.countryCode)}
            </label><input
              id={data.fields.countryCode}
              name={data.fields.countryCode}
              type="text"
              autocomplete="country"
              maxlength="2"
              minlength="2"
              pattern={'[A-Za-z]{2}'}
              required
              value={formValue(data.fields.countryCode)}
              aria-invalid={fieldError(data.fields.countryCode)
                ? 'true'
                : undefined}
              aria-describedby={fieldError(data.fields.countryCode)
                ? errorId(data.fields.countryCode)
                : undefined}
            />{#if fieldError(data.fields.countryCode)}<p
                id={errorId(data.fields.countryCode)}
                class="field-error"
              >
                {message(errorMessageKey(fieldError(data.fields.countryCode)))}
              </p>{/if}
          </div>
          <div class="booking-field booking-field-wide">
            <label for={data.fields.specialWishes}>
              {message(data.messageKeys.specialWishes)}
              <span>({message(data.messageKeys.optional)})</span>
            </label><textarea
              id={data.fields.specialWishes}
              name={data.fields.specialWishes}
              maxlength={data.bounds.specialWishesCharacters}
              rows="5"
              aria-invalid={fieldError(data.fields.specialWishes)
                ? 'true'
                : undefined}
              aria-describedby={fieldError(data.fields.specialWishes)
                ? errorId(data.fields.specialWishes)
                : undefined}>{formValue(data.fields.specialWishes)}</textarea
            >{#if fieldError(data.fields.specialWishes)}<p
                id={errorId(data.fields.specialWishes)}
                class="field-error"
              >
                {message(
                  errorMessageKey(fieldError(data.fields.specialWishes))
                )}
              </p>{/if}
          </div>
        </div>
      </fieldset>
      <fieldset>
        <legend>{message(data.messageKeys.legalLegend)}</legend>
        {#each data.legal as document (document.documentCode + ':' + document.versionLabel)}
          <input
            type="hidden"
            name={document.fields.document_code}
            value={document.documentCode}
          /><input
            type="hidden"
            name={document.fields.version_label}
            value={document.versionLabel}
          /><input
            type="hidden"
            name={document.fields.locale}
            value={document.locale}
          />
          {#if document.requirementCode === 'terms'}
            <label class="booking-checkbox" for="booking-terms">
              <input
                id="booking-terms"
                type="checkbox"
                name={document.fields.evidence}
                value="acknowledged"
                required
                checked={form?.termsAcknowledged === true}
                aria-invalid={fieldError(document.fields.evidence)
                  ? 'true'
                  : undefined}
                aria-describedby={fieldError(document.fields.evidence)
                  ? errorId(document.fields.evidence)
                  : undefined}
              /><span>{message(data.messageKeys.termsAcknowledgement)}</span>
            </label>
            {#if fieldError(document.fields.evidence)}<p
                id={errorId(document.fields.evidence)}
                class="field-error"
              >
                {message(errorMessageKey(fieldError(document.fields.evidence)))}
              </p>{/if}<a href={document.href}>
              {message(data.messageKeys.termsLink)}
            </a>
          {:else}
            <input
              type="hidden"
              name={document.fields.evidence}
              value="presented"
            />
            <p>
              {message(data.messageKeys.privacyNotice)}
              <a href={document.href}>
                {message(data.messageKeys.privacyLink)}
              </a>
            </p>
          {/if}
        {/each}
      </fieldset>
      <AltchaWidget
        challengeUrl={data.abuseChallengeUrl}
        responseField={data.transportFields.abuseProof}
        fallbackHref={data.abuseFallbackHref}
        fallbackLabel={abuseFallbackLabel}
        language={data.locale}
        unavailableMessage={abuseUnavailableMessage}
      />
      <button class="booking-submit" type="submit">
        {message(data.messageKeys.reviewContinue)}
        <span aria-hidden="true">→</span>
      </button>
    </form>
  {/if}
</main>

<style>
  .booking-page {
    --booking-surface: var(--cms-color-surface, Canvas);
    --booking-text: var(--cms-color-text, CanvasText);
    --booking-muted: color-mix(in srgb, var(--booking-text) 66%, transparent);
    --booking-line: color-mix(in srgb, var(--booking-text) 20%, transparent);
    --booking-soft: color-mix(in srgb, var(--booking-text) 7%, transparent);
    max-width: 74rem;
    margin: 0 auto;
    padding: clamp(3rem, 8vw, 7rem) clamp(1.1rem, 4vw, 3rem) 7rem;
    color: var(--booking-text);
  }
  .booking-header {
    max-width: 48rem;
    margin-bottom: clamp(2.5rem, 7vw, 5rem);
  }
  .booking-header h1 {
    margin: 0 0 1rem;
    font-size: clamp(2.8rem, 8vw, 6.8rem);
    line-height: 0.92;
    letter-spacing: -0.045em;
  }
  .booking-header > p:last-child {
    max-width: 42rem;
    margin: 0;
    color: var(--booking-muted);
    font-size: clamp(1rem, 2vw, 1.2rem);
    line-height: 1.65;
  }
  .booking-kicker {
    margin: 0 0 0.8rem;
    color: var(--booking-muted);
    font-size: 0.72rem;
    font-weight: 750;
    letter-spacing: 0.16em;
    text-transform: uppercase;
  }
  .booking-form {
    display: grid;
    gap: clamp(2rem, 5vw, 4rem);
  }
  .booking-form-trap {
    position: fixed;
    left: -100vw;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  fieldset {
    min-width: 0;
    margin: 0;
    padding: 1.5rem 0 0;
    border: 0;
    border-top: 1px solid var(--booking-line);
  }
  legend {
    padding: 0 1.2rem 0 0;
    font-size: clamp(1.35rem, 3vw, 2rem);
    font-weight: 650;
  }
  fieldset > p {
    max-width: 48rem;
    color: var(--booking-muted);
  }
  .booking-grid {
    display: grid;
    gap: 1rem;
  }
  .booking-grid-two {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .booking-grid-three {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .booking-field {
    display: grid;
    align-content: start;
    gap: 0.45rem;
  }
  .booking-field-wide {
    grid-column: 1 / -1;
  }
  .booking-field label {
    color: var(--booking-muted);
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .booking-field label span {
    text-transform: none;
  }
  input,
  textarea,
  button {
    box-sizing: border-box;
    font: inherit;
  }
  .booking-field input,
  textarea {
    width: 100%;
    min-height: 3.25rem;
    padding: 0.75rem 0.85rem;
    border: 1px solid var(--booking-line);
    border-radius: 0.25rem;
    background: var(--booking-surface);
    color: inherit;
  }
  textarea {
    min-height: 9rem;
    resize: vertical;
  }
  input[aria-invalid='true'],
  textarea[aria-invalid='true'] {
    border-color: var(--cms-color-danger, #b42318);
  }
  .field-error {
    margin: 0.45rem 0 0;
    color: var(--cms-color-danger, #b42318);
    font-size: 0.88rem;
  }
  a {
    color: inherit;
    text-underline-offset: 0.22em;
  }
  .booking-submit {
    justify-self: start;
    display: inline-flex;
    align-items: center;
    gap: 1.4rem;
    min-height: 3.5rem;
    padding: 0.85rem 1.2rem;
    border: 1px solid var(--booking-text);
    border-radius: 0;
    background: var(--booking-text);
    color: var(--booking-surface);
    cursor: pointer;
    font-weight: 700;
  }
  .booking-submit.secondary {
    margin-top: 1.5rem;
    background: transparent;
    color: var(--booking-text);
  }
  .booking-submit span {
    font-size: 1.25rem;
  }
  button:focus-visible,
  input:focus-visible,
  textarea:focus-visible,
  a:focus-visible,
  summary:focus-visible,
  .booking-error-summary:focus-visible {
    outline: 3px solid var(--cms-color-focus, Highlight);
    outline-offset: 3px;
  }
  .booking-status,
  .booking-error-summary {
    margin: 0 0 2rem;
    padding: 1rem;
    border: 1px solid currentColor;
  }
  .booking-error-summary h2 {
    margin-top: 0;
    font-size: 1.15rem;
  }
  .booking-security-deposit {
    margin-top: 1.6rem;
    padding-top: 1.2rem;
    border-top: 1px solid var(--booking-line);
  }
  .booking-security-deposit h3 {
    margin: 0 0 0.6rem;
    font-size: 1rem;
  }
  .booking-security-deposit p {
    margin: 0.4rem 0;
    line-height: 1.6;
  }
  .booking-review {
    margin-bottom: 1.25rem;
    padding: clamp(1.25rem, 4vw, 2.4rem);
    border: 1px solid var(--booking-line);
    background: var(--booking-soft);
  }
  .booking-review-heading {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 2rem;
    padding-bottom: 1.6rem;
    border-bottom: 1px solid var(--booking-line);
  }
  .booking-review-heading h2 {
    margin: 0;
    font-size: clamp(1.5rem, 4vw, 2.7rem);
    font-weight: 500;
  }
  .booking-review-heading h2 span {
    color: var(--booking-muted);
  }
  .booking-review-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 1.25rem;
    margin: 1.6rem 0 0;
  }
  .booking-review-grid div {
    display: grid;
    gap: 0.3rem;
  }
  .booking-review-grid dt {
    color: var(--booking-muted);
    font-size: 0.75rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .booking-review-grid dd {
    margin: 0;
    font-variant-numeric: tabular-nums;
  }
  .booking-review-total dd {
    font-size: 1.35rem;
    font-weight: 750;
  }
  .booking-review-expiry {
    margin: 1.6rem 0 0;
    color: var(--booking-muted);
    font-size: 0.85rem;
    font-variant-numeric: tabular-nums;
  }
  .booking-change-stay {
    margin: 0 0 clamp(2.5rem, 6vw, 5rem);
    border-bottom: 1px solid var(--booking-line);
  }
  .booking-change-stay summary {
    display: flex;
    justify-content: space-between;
    padding: 1.2rem 0;
    cursor: pointer;
    font-weight: 700;
    list-style: none;
  }
  .booking-change-stay summary::-webkit-details-marker {
    display: none;
  }
  .booking-change-stay[open] summary span {
    transform: rotate(45deg);
  }
  .booking-reprice-form {
    padding: 1.5rem 0 2rem;
  }
  .booking-reprice-quantities {
    margin-top: 1.5rem;
  }
  .booking-details-form {
    margin-top: 2rem;
  }
  .booking-checkbox {
    display: flex;
    gap: 0.65rem;
    align-items: flex-start;
    margin: 0.7rem 0;
  }
  .booking-checkbox input {
    width: auto;
    margin-top: 0.28rem;
  }
  @media (max-width: 48rem) {
    .booking-grid-two,
    .booking-grid-three,
    .booking-review-grid {
      grid-template-columns: 1fr;
    }
    .booking-review-heading {
      display: grid;
    }
  }
</style>
