type DatabaseErrorShape = {
  readonly code?: unknown;
  readonly errno?: unknown;
  readonly sqlState?: unknown;
  readonly cause?: unknown;
};

function shape(error: unknown): DatabaseErrorShape {
  return error && typeof error === 'object'
    ? (error as DatabaseErrorShape)
    : {};
}

export function isRetryableConsentDatabaseError(error: unknown): boolean {
  const candidate = shape(error);
  return (
    candidate.code === 'ER_LOCK_DEADLOCK' ||
    candidate.code === 'ER_LOCK_WAIT_TIMEOUT' ||
    candidate.code === 'ER_CHECKREAD' ||
    candidate.errno === 1213 ||
    candidate.errno === 1205 ||
    candidate.errno === 1020 ||
    candidate.sqlState === '40001' ||
    (candidate.cause !== undefined &&
      isRetryableConsentDatabaseError(candidate.cause))
  );
}
