/* Namespace provider attempt identities without changing any Payments 0001
 * bytes or existing rows. Nullable references remain valid for attempts that
 * have not reached a provider yet. */
ALTER TABLE payments_collection_attempts
  ADD UNIQUE KEY payments_attempts_provider_reference_unique
    (provider_key, provider_attempt_reference);
